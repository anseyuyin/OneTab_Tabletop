package com.onetab.lansignal.core;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * 局域网联机信令服务（纯 Java，无 Android 依赖）：
 *   - 托管测试页面（内嵌 HTML 字节）
 *   - HTTP API：房间列表 / 创建 / 申请加入 / 审批 / 移除 / 离开 / 信令转发
 *   - SSE 长连接：实时推送房间列表、申请、成员在线状态与 WebRTC offer/answer
 * 只负责握手信令；计分、压测等数据在设备间 WebRTC DataChannel 上直连。
 */
public final class SignalServer {
    public static final String APP = "lan-signal";
    public static final String VERSION = "1.0.0";
    public static final long HOST_GRACE_MS = 45000L;
    public static final long PENDING_TTL_MS = 120000L;
    public static final int MAX_MEMBERS = 12;
    /** 房间所属游戏标记缺省值：客户端未带 game 字段时归入此标记 */
    public static final String GAME_DEFAULT = "default";

    public interface Listener {
        void onLog(String line);
    }

    private static final class Room {
        String id;
        String name;
        String game = GAME_DEFAULT;   // 游戏标记：房间列表 / 申请加入均按此隔离
        String hostCid;
        String hostName;
        String hostToken;
        long createdAt;
        long hostOfflineAt;
        boolean playing;              // 房主上报：对局进行中（大厅 / 准备开局为 false）
        int midSeq;
        final Map<String, Member> members = new LinkedHashMap<>();
        final List<Pending> pending = new ArrayList<>();
    }

    private static final class Member {
        String mid;
        String cid;
        String name;
        String token;
        long joinedAt;
        boolean online;
    }

    private static final class Pending {
        String reqId;
        String cid;
        String name;
        long at;
    }

    private static final class SseClient {
        final String cid;
        final Socket socket;
        final OutputStream out;
        volatile boolean dead;
        String roomId;
        String mid;
        boolean host;
        String game = GAME_DEFAULT;   // 该 SSE 连接订阅的游戏标记（只推送同标记房间）

        SseClient(String cid, Socket socket, OutputStream out) {
            this.cid = cid;
            this.socket = socket;
            this.out = out;
        }

        synchronized boolean sendRaw(String text) {
            if (dead) return false;
            try {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                out.flush();
                return true;
            } catch (IOException e) {
                dead = true;
                return false;
            }
        }

        synchronized boolean send(String event, Object data) {
            if (dead) return false;
            String frame = "event: " + event + "\ndata: " + MiniJson.stringify(data) + "\n\n";
            return sendRaw(frame);
        }

        void closeQuietly() {
            dead = true;
            try { socket.close(); } catch (IOException ignored) {}
        }
    }

    private static final class Req {
        String method;
        String path;
        Map<String, String> query;
        Map<String, String> headers;
        byte[] body;
    }

    private final byte[] html;
    private final String serverName;
    private final Listener listener;
    private final ServerSocket serverSocket;
    private final int port;
    private volatile boolean running;
    private Thread acceptThread;
    private final ThreadFactory daemonFactory = r -> {
        Thread t = new Thread(r, "lansignal");
        t.setDaemon(true);
        return t;
    };
    private final ExecutorService pool = Executors.newCachedThreadPool(daemonFactory);
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(daemonFactory);
    private final SecureRandom rnd = new SecureRandom();
    private final Object lock = new Object();
    private final Map<String, Room> rooms = new LinkedHashMap<>();
    private final Map<String, SseClient> clients = new LinkedHashMap<>();
    private final Pattern cidPattern = Pattern.compile("[A-Za-z0-9_-]{4,40}");
    private static final char[] ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray();

    public SignalServer(int requestedPort, byte[] html, String serverName, Listener listener) throws IOException {
        this.html = html == null ? new byte[0] : html;
        this.serverName = serverName == null || serverName.trim().isEmpty() ? "局域联机信令" : serverName.trim();
        this.listener = listener;
        ServerSocket ss = new ServerSocket();
        ss.setReuseAddress(true);
        ss.bind(new InetSocketAddress(requestedPort), 64);
        this.serverSocket = ss;
        this.port = ss.getLocalPort();
    }

    public int getPort() { return port; }
    public String getServerName() { return serverName; }

    public void start() {
        if (running) return;
        running = true;
        acceptThread = new Thread(this::acceptLoop, "lansignal-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        scheduler.scheduleAtFixedRate(this::sweepSafe, 1000L, 1000L, TimeUnit.MILLISECONDS);
        log("信令服务已启动，端口 " + port);
    }

    public void stop() {
        if (!running) return;
        running = false;
        try { serverSocket.close(); } catch (IOException ignored) {}
        synchronized (lock) {
            for (SseClient c : new ArrayList<>(clients.values())) c.closeQuietly();
            clients.clear();
            rooms.clear();
        }
        scheduler.shutdownNow();
        pool.shutdownNow();
        log("信令服务已停止");
    }

    public int roomCount() { synchronized (lock) { return rooms.size(); } }
    public int clientCount() { synchronized (lock) { return clients.size(); } }

    private void log(String line) {
        if (listener != null) {
            try { listener.onLog(line); } catch (Exception ignored) {}
        }
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = serverSocket.accept();
                s.setTcpNoDelay(true);
                pool.execute(() -> handleConnection(s));
            } catch (IOException e) {
                if (running) log("accept 失败：" + e.getMessage());
            }
        }
    }

    /* ====================== HTTP 连接入口 ====================== */

    private void handleConnection(Socket socket) {
        boolean hijacked = false;
        try {
            socket.setSoTimeout(15000);
            Req req = readRequest(socket.getInputStream());
            if (req == null) return;
            if ("OPTIONS".equals(req.method)) {
                sendEmpty(socket, 204, cors());
                return;
            }
            String p = req.path;
            if ("GET".equals(req.method) && ("/api/events".equals(p))) {
                handleEvents(socket, req);
                hijacked = true;
                return;
            }
            if ("GET".equals(req.method) && "/api/health".equals(p)) {
                sendJson(socket, 200, health(req));
                return;
            }
            if ("POST".equals(req.method) && "/api/rooms".equals(p)) {
                handleCreateRoom(socket, req);
                return;
            }
            if ("POST".equals(req.method) && "/api/signal".equals(p)) {
                handleSignal(socket, req);
                return;
            }
            if ("POST".equals(req.method) && p.startsWith("/api/rooms/")) {
                String[] seg = p.split("/");
                // ["", "api", "rooms", id, action]
                if (seg.length == 5) {
                    String id = urlDecode(seg[3]);
                    String action = seg[4];
                    if ("join".equals(action)) { handleJoin(socket, req, id); return; }
                    if ("approve".equals(action)) { handleApprove(socket, req, id); return; }
                    if ("kick".equals(action)) { handleKick(socket, req, id); return; }
                    if ("leave".equals(action)) { handleLeave(socket, req, id); return; }
                    if ("cancel".equals(action)) { handleCancel(socket, req, id); return; }
                    if ("status".equals(action)) { handleStatus(socket, req, id); return; }
                }
            }
            if ("GET".equals(req.method) && ("/".equals(p) || "/index.html".equals(p) || "/lab.html".equals(p) || "/lan_webrtc_lab.html".equals(p) || "/tools/lan_webrtc_lab.html".equals(p))) {
                sendHtml(socket);
                return;
            }
            if ("GET".equals(req.method) && "/favicon.ico".equals(p)) {
                sendEmpty(socket, 204, cors());
                return;
            }
            if (p.startsWith("/api/")) sendJson(socket, 404, MiniJson.obj("ok", false, "error", "接口不存在"));
            else sendText(socket, 404, "Not Found");
        } catch (Exception e) {
            try { sendJson(socket, 400, MiniJson.obj("ok", false, "error", "请求处理失败：" + safeMsg(e))); } catch (Exception ignored) {}
        } finally {
            if (!hijacked) closeQuietly(socket);
        }
    }

    private Req readRequest(InputStream rawIn) throws IOException {
        BufferedInputStream in = new BufferedInputStream(rawIn);
        String line = readLine(in);
        if (line == null || line.isEmpty()) return null;
        String[] parts = line.split(" ");
        if (parts.length < 2) return null;
        Req r = new Req();
        r.method = parts[0].toUpperCase(Locale.ROOT);
        String target = parts[1];
        int q = target.indexOf('?');
        r.path = q >= 0 ? target.substring(0, q) : target;
        r.query = new HashMap<>();
        if (q >= 0) {
            for (String kv : target.substring(q + 1).split("&")) {
                if (kv.isEmpty()) continue;
                int eq = kv.indexOf('=');
                String k = eq >= 0 ? kv.substring(0, eq) : kv;
                String v = eq >= 0 ? kv.substring(eq + 1) : "";
                r.query.put(urlDecode(k), urlDecode(v));
            }
        }
        r.headers = new HashMap<>();
        for (int i = 0; i < 120; i++) {
            String h = readLine(in);
            if (h == null || h.isEmpty()) break;
            int c = h.indexOf(':');
            if (c > 0) r.headers.put(h.substring(0, c).trim().toLowerCase(Locale.ROOT), h.substring(c + 1).trim());
        }
        int len = 0;
        String cl = r.headers.get("content-length");
        if (cl != null) {
            try { len = Integer.parseInt(cl.trim()); } catch (NumberFormatException e) { throw new IOException("Content-Length 无效"); }
        }
        if (len < 0 || len > 1024 * 1024) throw new IOException("请求体过大");
        byte[] body = new byte[len];
        int off = 0;
        while (off < len) {
            int n = in.read(body, off, len - off);
            if (n < 0) throw new IOException("请求体不完整");
            off += n;
        }
        r.body = body;
        return r;
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) >= 0) {
            if (c == '\n') break;
            if (buf.size() > 8192) throw new IOException("请求行过长");
            buf.write(c);
        }
        if (c < 0 && buf.size() == 0) return null;
        String s = new String(buf.toByteArray(), StandardCharsets.UTF_8);
        if (s.endsWith("\r")) s = s.substring(0, s.length() - 1);
        return s;
    }

    private Map<String, Object> readJsonBody(Req req) throws IOException {
        if (req.body == null || req.body.length == 0) return new LinkedHashMap<>();
        Object o = MiniJson.parse(new String(req.body, StandardCharsets.UTF_8));
        Map<String, Object> m = MiniJson.asMap(o);
        if (m == null) throw new IOException("JSON 必须是对象");
        return m;
    }

    /* ====================== HTTP 响应 ====================== */

    private static List<String> cors() {
        List<String> h = new ArrayList<>();
        h.add("Access-Control-Allow-Origin: *");
        h.add("Access-Control-Allow-Methods: GET, POST, OPTIONS");
        h.add("Access-Control-Allow-Headers: Content-Type");
        h.add("Access-Control-Max-Age: 600");
        return h;
    }

    private void sendJson(Socket s, int status, Object obj) throws IOException {
        byte[] b = MiniJson.stringify(obj).getBytes(StandardCharsets.UTF_8);
        List<String> h = cors();
        h.add("Content-Type: application/json; charset=utf-8");
        h.add("Cache-Control: no-store");
        writeResponse(s, status, "application/json; charset=utf-8", b, h);
    }

    private void sendText(Socket s, int status, String text) throws IOException {
        writeResponse(s, status, "text/plain; charset=utf-8", text.getBytes(StandardCharsets.UTF_8), cors());
    }

    private void sendHtml(Socket s) throws IOException {
        writeResponse(s, 200, "text/html; charset=utf-8", html, null);
    }

    private void sendEmpty(Socket s, int status, List<String> extra) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(status).append(' ').append(statusText(status)).append("\r\n");
        sb.append("Access-Control-Allow-Origin: *\r\n");
        sb.append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
        sb.append("Access-Control-Allow-Headers: Content-Type\r\n");
        sb.append("Access-Control-Max-Age: 600\r\n");
        sb.append("Content-Length: 0\r\nConnection: close\r\n\r\n");
        OutputStream out = s.getOutputStream();
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private void writeResponse(Socket s, int status, String contentType, byte[] body, List<String> extraHeaders) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(status).append(' ').append(statusText(status)).append("\r\n");
        sb.append("Content-Type: ").append(contentType).append("\r\n");
        sb.append("Content-Length: ").append(body.length).append("\r\n");
        sb.append("Cache-Control: no-store\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        sb.append("Connection: close\r\n");
        if (extraHeaders != null) for (String h : extraHeaders) sb.append(h).append("\r\n");
        sb.append("\r\n");
        OutputStream out = s.getOutputStream();
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static String statusText(int status) {
        switch (status) {
            case 200: return "OK";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 409: return "Conflict";
            case 429: return "Too Many Requests";
            default: return "Error";
        }
    }

    /* ====================== 数据查询与事件 ====================== */

    /**
     * 健康检查 / 房间列表。
     * 带 ?game=xxx：只返回该游戏标记下的房间，并给出 otherRooms（其他标记被隐藏的房间数）；
     * 不带 game：返回全部房间（供探测与服务端自检），同时附 games 计数。
     */
    private Map<String, Object> health(Req req) {
        synchronized (lock) {
            boolean scoped = req != null && req.query != null && req.query.containsKey("game");
            String game = scoped ? cleanGame(req.query.get("game")) : "";
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("ok", true);
            m.put("app", APP);
            m.put("version", VERSION);
            m.put("name", serverName);
            m.put("port", port);
            m.put("time", System.currentTimeMillis());
            if (scoped) {
                m.put("game", game);
                m.put("rooms", roomSummariesForGameLocked(game));
                m.put("otherRooms", countOtherGamesLocked(game));
            } else {
                m.put("rooms", roomSummariesLocked());
            }
            m.put("totalRooms", rooms.size());
            m.put("games", gameCountsLocked());
            m.put("clients", clients.size());
            return m;
        }
    }

    private Map<String, Object> roomSummaryLocked(Room r) {
        int online = 0;
        for (Member m : r.members.values()) if (m.online) online++;
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("id", r.id);
        o.put("name", r.name);
        o.put("game", r.game);
        o.put("hostName", r.hostName);
        o.put("members", r.members.size());
        o.put("online", online);
        o.put("pending", r.pending.size());
        o.put("hostOnline", r.hostOfflineAt == 0);
        o.put("playing", r.playing);
        o.put("createdAt", r.createdAt);
        return o;
    }

    private List<Object> roomSummariesLocked() {
        List<Object> list = new ArrayList<>();
        for (Room r : rooms.values()) list.add(roomSummaryLocked(r));
        return list;
    }

    private List<Object> roomSummariesForGameLocked(String game) {
        List<Object> list = new ArrayList<>();
        for (Room r : rooms.values()) if (r.game.equals(game)) list.add(roomSummaryLocked(r));
        return list;
    }

    private int countOtherGamesLocked(String game) {
        int n = 0;
        for (Room r : rooms.values()) if (!r.game.equals(game)) n++;
        return n;
    }

    private Map<String, Object> gameCountsLocked() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Room r : rooms.values()) {
            Object cur = m.get(r.game);
            m.put(r.game, cur instanceof Integer ? ((Integer) cur) + 1 : 1);
        }
        return m;
    }

    /** 某个游戏标记可见的房间列表载荷：本标记房间 + 其他标记被隐藏的房间数 */
    private Map<String, Object> roomsPayloadLocked(String game) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("game", game);
        data.put("rooms", roomSummariesForGameLocked(game));
        data.put("otherRooms", countOtherGamesLocked(game));
        return data;
    }

    private List<Object> membersForHostLocked(Room r) {
        List<Object> list = new ArrayList<>();
        for (Member m : r.members.values()) {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("mid", m.mid);
            o.put("cid", m.cid);
            o.put("name", m.name);
            o.put("online", m.online);
            o.put("joinedAt", m.joinedAt);
            list.add(o);
        }
        return list;
    }

    private List<Object> membersPublicLocked(Room r) {
        List<Object> list = new ArrayList<>();
        for (Member m : r.members.values()) {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("mid", m.mid);
            o.put("name", m.name);
            o.put("online", m.online);
            o.put("joinedAt", m.joinedAt);
            list.add(o);
        }
        return list;
    }

    private List<Object> pendingListLocked(Room r) {
        List<Object> list = new ArrayList<>();
        for (Pending p : r.pending) {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("reqId", p.reqId);
            o.put("cid", p.cid);
            o.put("name", p.name);
            o.put("at", p.at);
            list.add(o);
        }
        return list;
    }

    private Map<String, Object> roomInfo(Room r) {
        return MiniJson.obj("id", r.id, "name", r.name, "hostName", r.hostName, "game", r.game, "playing", r.playing);
    }

    private Map<String, Object> hostSessionLocked(Room r) {
        return MiniJson.obj(
                "role", "host",
                "room", roomInfo(r),
                "token", r.hostToken,
                "hostCid", r.hostCid,
                "hostName", r.hostName,
                "members", membersForHostLocked(r),
                "pending", pendingListLocked(r),
                "hostOnline", r.hostOfflineAt == 0
        );
    }

    private Map<String, Object> guestSessionLocked(Room r, Member m) {
        return MiniJson.obj(
                "role", "guest",
                "room", roomInfo(r),
                "token", m.token,
                "mid", m.mid,
                "hostCid", r.hostCid,
                "hostName", r.hostName,
                "hostOnline", r.hostOfflineAt == 0,
                "members", membersPublicLocked(r)
        );
    }

    private Map<String, Object> roomStateForHostLocked(Room r) {
        return MiniJson.obj(
                "roomId", r.id,
                "hostOnline", r.hostOfflineAt == 0,
                "playing", r.playing,
                "members", membersForHostLocked(r),
                "pending", pendingListLocked(r)
        );
    }

    private boolean emitLocked(String cid, String event, Object data) {
        if (cid == null) return false;
        SseClient c = clients.get(cid);
        if (c == null || c.dead) return false;
        return c.send(event, data);
    }

    /** 按每个 SSE 连接订阅的游戏标记分别推送（只推同标记房间，其他游戏只给隐藏数量） */
    @SuppressWarnings("unchecked")
    private void broadcastRoomsLocked() {
        List<SseClient> list = new ArrayList<>(clients.values());
        Map<String, Object> cache = new HashMap<>();
        for (SseClient c : list) {
            if (c.dead || c.cid == null) continue;
            String g = c.game == null ? GAME_DEFAULT : c.game;
            Map<String, Object> data = (Map<String, Object>) cache.get(g);
            if (data == null) { data = roomsPayloadLocked(g); cache.put(g, data); }
            c.send("rooms", data);
        }
    }

    private void broadcastRoomStateToHostLocked(Room r) {
        emitLocked(r.hostCid, "roomState", roomStateForHostLocked(r));
    }

    private void broadcastToMembersLocked(Room r, String event, Object data) {
        for (Member m : r.members.values()) {
            SseClient c = clients.get(m.cid);
            if (c != null && !c.dead) c.send(event, data);
        }
    }

    private String newId(char prefix, int hexBytes) {
        byte[] b = new byte[hexBytes];
        rnd.nextBytes(b);
        StringBuilder sb = new StringBuilder();
        if (prefix != 0) sb.append(prefix);
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    private String newRoomIdLocked() {
        for (int attempt = 0; attempt < 200; attempt++) {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 4; i++) sb.append(ROOM_CHARS[rnd.nextInt(ROOM_CHARS.length)]);
            String id = sb.toString();
            if (!rooms.containsKey(id)) return id;
        }
        throw new IllegalStateException("无法生成房间码");
    }

    private static String cleanName(Object raw, String fallback) {
        String s = raw == null ? "" : String.valueOf(raw);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 0x20 && c != 0x7f && c != '<' && c != '>') sb.append(c);
        }
        String out = sb.toString().trim();
        if (out.length() > 16) out = out.substring(0, 16);
        return out.isEmpty() ? fallback : out;
    }

    /** 游戏标记：仅保留小写字母 / 数字 / - _，最长 24；缺省或非法时归入 default */
    private static String cleanGame(Object raw) {
        String s = raw == null ? "" : String.valueOf(raw).trim().toLowerCase(Locale.ROOT);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length() && sb.length() < 24; i++) {
            char c = s.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_') sb.append(c);
        }
        String out = sb.toString();
        return out.isEmpty() ? GAME_DEFAULT : out;
    }

    private static String cleanRoomName(Object raw, String fallback) {
        String s = raw == null ? "" : String.valueOf(raw);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 0x20 && c != 0x7f && c != '<' && c != '>') sb.append(c);
        }
        String out = sb.toString().trim();
        if (out.length() > 24) out = out.substring(0, 24);
        return out.isEmpty() ? fallback : out;
    }

    private boolean validCid(String cid) {
        return cid != null && cidPattern.matcher(cid).matches();
    }

    /* ====================== SSE ====================== */

    private void handleEvents(Socket socket, Req req) throws IOException {
        String cid = req.query.get("cid");
        if (!validCid(cid)) {
            sendJson(socket, 400, MiniJson.obj("ok", false, "error", "cid 无效"));
            return;
        }
        OutputStream out = socket.getOutputStream();
        String headers = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: text/event-stream; charset=utf-8\r\n" +
                "Cache-Control: no-cache, no-store, no-transform\r\n" +
                "Connection: keep-alive\r\n" +
                "X-Accel-Buffering: no\r\n" +
                "Access-Control-Allow-Origin: *\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.flush();
        socket.setSoTimeout(0);

        SseClient client = new SseClient(cid, socket, out);
        client.game = cleanGame(req.query.get("game"));
        synchronized (lock) {
            SseClient old = clients.put(cid, client);
            if (old != null) {
                old.dead = true;
                closeQuietly(old.socket);
            }
            Room hostRoom = null;
            for (Room r : rooms.values()) if (r.hostCid.equals(cid)) { hostRoom = r; break; }
            Room memberRoom = null;
            Member member = null;
            if (hostRoom == null) {
                for (Room r : rooms.values()) {
                    for (Member m : r.members.values()) {
                        if (m.cid.equals(cid)) { memberRoom = r; member = m; break; }
                    }
                    if (member != null) break;
                }
            }
            if (hostRoom != null) client.game = hostRoom.game;
            else if (memberRoom != null) client.game = memberRoom.game;
            Map<String, Object> hello = new LinkedHashMap<>();
            hello.put("cid", cid);
            hello.put("app", APP);
            hello.put("version", VERSION);
            hello.put("time", System.currentTimeMillis());
            hello.put("server", MiniJson.obj("name", serverName, "port", port));
            hello.put("game", client.game);
            hello.put("rooms", roomSummariesForGameLocked(client.game));
            hello.put("otherRooms", countOtherGamesLocked(client.game));
            hello.put("session", null);
            if (hostRoom != null) {
                boolean wasOffline = hostRoom.hostOfflineAt != 0;
                hostRoom.hostOfflineAt = 0;
                client.roomId = hostRoom.id;
                client.host = true;
                hello.put("session", hostSessionLocked(hostRoom));
                client.send("hello", hello);
                client.send("roomState", roomStateForHostLocked(hostRoom));
                if (wasOffline) {
                    broadcastToMembersLocked(hostRoom, "hostOnline", MiniJson.obj("hostCid", hostRoom.hostCid, "hostName", hostRoom.hostName));
                }
                log("房主 " + hostRoom.hostName + " 信令上线（房间 " + hostRoom.id + "）");
            } else if (memberRoom != null && member != null) {
                member.online = true;
                client.roomId = memberRoom.id;
                client.mid = member.mid;
                hello.put("session", guestSessionLocked(memberRoom, member));
                client.send("hello", hello);
                broadcastRoomStateToHostLocked(memberRoom);
                emitLocked(memberRoom.hostCid, "memberOnline", MiniJson.obj("mid", member.mid, "cid", member.cid, "name", member.name));
                log("成员 " + member.name + " 信令上线（房间 " + memberRoom.id + "）");
            } else {
                client.send("hello", hello);
            }
            broadcastRoomsLocked();
        }

        try {
            while (running && !client.dead) {
                Thread.sleep(2000L);
                if (!client.sendRaw(": ping\n\n")) break;
            }
        } catch (InterruptedException ignored) {
        } finally {
            cleanupClient(client);
            closeQuietly(socket);
        }
    }

    private void cleanupClient(SseClient c) {
        synchronized (lock) {
            if (clients.get(c.cid) != c) return;
            clients.remove(c.cid);
            Room room = c.roomId != null ? rooms.get(c.roomId) : null;
            if (room != null) {
                if (c.host) {
                    if (room.hostOfflineAt == 0) {
                        room.hostOfflineAt = System.currentTimeMillis();
                        broadcastToMembersLocked(room, "hostOffline", MiniJson.obj("graceMs", HOST_GRACE_MS));
                        log("房主信令离线（房间 " + room.id + "，保留 " + (HOST_GRACE_MS / 1000) + " 秒）");
                    }
                } else if (c.mid != null) {
                    Member m = room.members.get(c.mid);
                    if (m != null && m.cid.equals(c.cid)) {
                        m.online = false;
                        broadcastRoomStateToHostLocked(room);
                        emitLocked(room.hostCid, "memberOffline", MiniJson.obj("mid", m.mid, "cid", m.cid, "name", m.name));
                        log("成员 " + m.name + " 信令离线（房间 " + room.id + "）");
                    }
                }
            }
            broadcastRoomsLocked();
        }
    }

    /* ====================== API 实现 ====================== */

    private void handleCreateRoom(Socket socket, Req req) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        String cid = MiniJson.str(body, "cid", "");
        if (!validCid(cid)) { sendJson(socket, 400, MiniJson.obj("ok", false, "error", "cid 无效")); return; }
        String name = cleanName(body.get("name"), "玩家");
        Map<String, Object> resp;
        synchronized (lock) {
            List<Room> old = new ArrayList<>();
            for (Room r : rooms.values()) if (r.hostCid.equals(cid)) old.add(r);
            for (Room r : old) closeRoomLocked(r, "replaced");
            Room r = new Room();
            r.id = newRoomIdLocked();
            r.hostCid = cid;
            r.hostName = name;
            r.name = cleanRoomName(body.get("roomName"), name + " 的房间");
            r.game = cleanGame(body.get("game"));
            r.hostToken = newId((char) 0, 12);
            r.createdAt = System.currentTimeMillis();
            r.hostOfflineAt = 0;
            rooms.put(r.id, r);
            SseClient hc = clients.get(cid);
            if (hc != null) { hc.roomId = r.id; hc.host = true; hc.mid = null; hc.game = r.game; }
            resp = new LinkedHashMap<>();
            resp.put("ok", true);
            resp.put("room", roomInfo(r));
            resp.put("token", r.hostToken);
            resp.put("cid", cid);
            resp.put("hostName", r.hostName);
            broadcastRoomsLocked();
            log("创建房间 " + r.id + "「" + r.name + "」房主 " + name);
        }
        sendJson(socket, 200, resp);
    }

    private void handleJoin(Socket socket, Req req, String roomId) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        String cid = MiniJson.str(body, "cid", "");
        if (!validCid(cid)) { sendJson(socket, 400, MiniJson.obj("ok", false, "error", "cid 无效")); return; }
        String name = cleanName(body.get("name"), "玩家");
        String game = cleanGame(body.get("game"));
        Map<String, Object> resp = null;
        int status = 200;
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r == null) {
                status = 404;
                resp = MiniJson.obj("ok", false, "error", "房间不存在或已关闭");
            } else if (!game.equals(r.game)) {
                status = 409;
                resp = MiniJson.obj("ok", false, "gameMismatch", true,
                        "error", "该房间属于其他游戏（标记 " + r.game + "），当前页面游戏标记为 " + game + "，不能加入");
            } else if (r.hostCid.equals(cid)) {
                status = 409;
                resp = MiniJson.obj("ok", false, "error", "你已经是该房间的房主");
            } else if (r.playing) {
                status = 409;
                resp = MiniJson.obj("ok", false, "playing", true, "error", "该房间正在对局中，请稍后再加入");
            } else {
                Member existing = null;
                for (Member m : r.members.values()) if (m.cid.equals(cid)) { existing = m; break; }
                if (existing != null) {
                    status = 409;
                    resp = MiniJson.obj("ok", false, "error", "已在该房间中（刷新页面会自动恢复连接）");
                } else {
                    Pending p = null;
                    for (Pending x : r.pending) if (x.cid.equals(cid)) { p = x; break; }
                    if (p == null) {
                        if (r.pending.size() >= 20) {
                            status = 429;
                            resp = MiniJson.obj("ok", false, "error", "待审批申请过多，请稍后再试");
                        } else {
                            p = new Pending();
                            p.reqId = newId('r', 4);
                            p.cid = cid;
                            p.name = name;
                            p.at = System.currentTimeMillis();
                            r.pending.add(p);
                            emitLocked(r.hostCid, "joinRequest", MiniJson.obj("reqId", p.reqId, "cid", p.cid, "name", p.name, "at", p.at));
                            log("加入申请 " + p.name + " → 房间 " + r.id);
                        }
                    } else {
                        p.name = name;
                    }
                    if (resp == null) {
                        resp = MiniJson.obj("ok", true, "pending", true, "reqId", p.reqId, "room", roomInfo(r));
                        broadcastRoomStateToHostLocked(r);
                        broadcastRoomsLocked();
                    }
                }
            }
        }
        sendJson(socket, status, resp);
    }

    private boolean hostAuth(Room r, Map<String, Object> body) {
        String token = MiniJson.str(body, "token", "");
        return r != null && r.hostToken.equals(token);
    }

    private void handleApprove(Socket socket, Req req, String roomId) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        Object acc = body.get("accept");
        boolean accept = !(acc instanceof Boolean) || ((Boolean) acc).booleanValue();
        String reqId = MiniJson.str(body, "reqId", "");
        Map<String, Object> resp;
        int status = 200;
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r == null) { status = 404; resp = MiniJson.obj("ok", false, "error", "房间已关闭"); }
            else if (!hostAuth(r, body)) { status = 403; resp = MiniJson.obj("ok", false, "error", "房主凭据无效"); }
            else {
                Pending p = null;
                for (Pending x : r.pending) if (x.reqId.equals(reqId)) { p = x; break; }
                if (p == null) { status = 404; resp = MiniJson.obj("ok", false, "error", "申请不存在或已处理"); }
                else if (!accept) {
                    r.pending.remove(p);
                    emitLocked(p.cid, "joinRejected", MiniJson.obj("reqId", p.reqId, "reason", "房主拒绝了申请"));
                    broadcastRoomStateToHostLocked(r);
                    broadcastRoomsLocked();
                    resp = MiniJson.obj("ok", true, "rejected", true);
                    log("拒绝 " + p.name + " 加入房间 " + r.id);
                } else if (r.members.size() >= MAX_MEMBERS) {
                    status = 409;
                    resp = MiniJson.obj("ok", false, "error", "房间人数已满（上限 " + MAX_MEMBERS + "）");
                } else if (r.playing) {
                    status = 409;
                    resp = MiniJson.obj("ok", false, "playing", true, "error", "该房间正在对局中，请稍后再加入");
                } else {
                    r.pending.remove(p);
                    Member m = new Member();
                    m.mid = "m" + (++r.midSeq);
                    m.cid = p.cid;
                    m.name = p.name;
                    m.token = newId((char) 0, 12);
                    m.joinedAt = System.currentTimeMillis();
                    SseClient mc = clients.get(m.cid);
                    m.online = mc != null && !mc.dead;
                    r.members.put(m.mid, m);
                    if (m.online) { mc.roomId = r.id; mc.mid = m.mid; mc.host = false; }
                    emitLocked(m.cid, "joinResult", MiniJson.obj(
                            "ok", true, "reqId", p.reqId, "room", roomInfo(r), "token", m.token,
                            "mid", m.mid, "hostCid", r.hostCid, "hostName", r.hostName,
                            "hostOnline", r.hostOfflineAt == 0, "members", membersPublicLocked(r)));
                    broadcastRoomStateToHostLocked(r);
                    broadcastRoomsLocked();
                    resp = MiniJson.obj("ok", true, "member", MiniJson.obj("mid", m.mid, "cid", m.cid, "name", m.name));
                    log("允许 " + m.name + " 加入房间 " + r.id + "（" + m.mid + "）");
                }
            }
        }
        sendJson(socket, status, resp);
    }

    /**
     * 房主上报房间是否处于对局中（playing=true/false）。
     * 进入对局时清理尚未审批的加入申请并告知申请人；广播 rooms 让房间列表显示「对局中」并禁止申请加入。
     */
    private void handleStatus(Socket socket, Req req, String roomId) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        Object pv = body.get("playing");
        Map<String, Object> resp;
        int status = 200;
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r == null) { status = 404; resp = MiniJson.obj("ok", false, "error", "房间已关闭"); }
            else if (!hostAuth(r, body)) { status = 403; resp = MiniJson.obj("ok", false, "error", "房主凭据无效"); }
            else if (!(pv instanceof Boolean)) { status = 400; resp = MiniJson.obj("ok", false, "error", "playing 必须是布尔值"); }
            else {
                boolean playing = ((Boolean) pv).booleanValue();
                if (r.playing != playing) {
                    r.playing = playing;
                    if (playing && !r.pending.isEmpty()) {
                        List<Pending> left = new ArrayList<>(r.pending);
                        r.pending.clear();
                        for (Pending p : left) emitLocked(p.cid, "joinRejected", MiniJson.obj("reqId", p.reqId, "reason", "房间已开始对局，请稍后再申请"));
                        broadcastRoomStateToHostLocked(r);
                    }
                    broadcastRoomsLocked();
                    log((playing ? "房间进入对局 " : "房间回到大厅 ") + r.id);
                }
                resp = MiniJson.obj("ok", true, "playing", r.playing);
            }
        }
        sendJson(socket, status, resp);
    }

    private void handleKick(Socket socket, Req req, String roomId) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        String mid = MiniJson.str(body, "mid", "");
        Map<String, Object> resp;
        int status = 200;
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r == null) { status = 404; resp = MiniJson.obj("ok", false, "error", "房间已关闭"); }
            else if (!hostAuth(r, body)) { status = 403; resp = MiniJson.obj("ok", false, "error", "房主凭据无效"); }
            else {
                Member m = r.members.remove(mid);
                if (m == null) { status = 404; resp = MiniJson.obj("ok", false, "error", "成员不存在"); }
                else {
                    SseClient mc = clients.get(m.cid);
                    if (mc != null && mid.equals(mc.mid)) { mc.mid = null; mc.roomId = null; }
                    emitLocked(m.cid, "kicked", MiniJson.obj("reason", "你已被房主移出房间", "mid", mid));
                    broadcastRoomStateToHostLocked(r);
                    broadcastRoomsLocked();
                    resp = MiniJson.obj("ok", true);
                    log("移除成员 " + m.name + "（房间 " + r.id + "）");
                }
            }
        }
        sendJson(socket, status, resp);
    }

    private void handleCancel(Socket socket, Req req, String roomId) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        String cid = MiniJson.str(body, "cid", "");
        Map<String, Object> resp = MiniJson.obj("ok", true);
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r != null && cid.length() > 0) {
                boolean removed = false;
                Iterator<Pending> it = r.pending.iterator();
                while (it.hasNext()) {
                    Pending p = it.next();
                    if (p.cid.equals(cid)) { it.remove(); removed = true; break; }
                }
                if (removed) {
                    broadcastRoomStateToHostLocked(r);
                    broadcastRoomsLocked();
                    log("取消加入申请（房间 " + r.id + "）");
                }
            }
        }
        sendJson(socket, 200, resp);
    }

    private void handleLeave(Socket socket, Req req, String roomId) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        String token = MiniJson.str(body, "token", "");
        Map<String, Object> resp;
        int status = 200;
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r == null) {
                resp = MiniJson.obj("ok", true);
            } else if (r.hostToken.equals(token)) {
                closeRoomLocked(r, "host-left");
                resp = MiniJson.obj("ok", true);
                log("房主离开，房间 " + roomId + " 已关闭");
            } else {
                Member found = null;
                for (Member m : r.members.values()) if (m.token.equals(token)) { found = m; break; }
                if (found == null) { status = 403; resp = MiniJson.obj("ok", false, "error", "凭据无效"); }
                else {
                    r.members.remove(found.mid);
                    SseClient mc = clients.get(found.cid);
                    if (mc != null && found.mid.equals(mc.mid)) { mc.mid = null; mc.roomId = null; }
                    emitLocked(r.hostCid, "memberLeft", MiniJson.obj("mid", found.mid, "cid", found.cid, "name", found.name));
                    broadcastRoomStateToHostLocked(r);
                    broadcastRoomsLocked();
                    resp = MiniJson.obj("ok", true);
                    log("成员 " + found.name + " 离开房间 " + roomId);
                }
            }
        }
        sendJson(socket, status, resp);
    }

    private void handleSignal(Socket socket, Req req) throws IOException {
        Map<String, Object> body = readJsonBody(req);
        String roomId = MiniJson.str(body, "room", "");
        String from = MiniJson.str(body, "from", "");
        String token = MiniJson.str(body, "token", "");
        String to = MiniJson.str(body, "to", "");
        Object msg = body.get("msg");
        Map<String, Object> resp;
        int status = 200;
        synchronized (lock) {
            Room r = rooms.get(roomId);
            if (r == null) { status = 404; resp = MiniJson.obj("ok", false, "error", "房间已关闭"); }
            else {
                boolean okSender = false;
                String fromMid = null;
                if (r.hostCid.equals(from) && r.hostToken.equals(token)) okSender = true;
                else {
                    for (Member m : r.members.values()) {
                        if (m.cid.equals(from) && m.token.equals(token)) { okSender = true; fromMid = m.mid; break; }
                    }
                }
                boolean okTarget = r.hostCid.equals(to);
                if (!okTarget) for (Member m : r.members.values()) if (m.cid.equals(to)) { okTarget = true; break; }
                if (!okSender) { status = 403; resp = MiniJson.obj("ok", false, "error", "发送者凭据无效"); }
                else if (!okTarget) { status = 400; resp = MiniJson.obj("ok", false, "error", "目标不在房间内"); }
                else if (msg == null) { status = 400; resp = MiniJson.obj("ok", false, "error", "缺少 msg"); }
                else {
                    SseClient tc = clients.get(to);
                    if (tc == null || tc.dead) {
                        resp = MiniJson.obj("ok", false, "error", "目标暂时离线");
                    } else {
                        boolean sent = tc.send("sig", MiniJson.obj("from", from, "fromMid", fromMid == null ? "" : fromMid, "room", r.id, "msg", msg));
                        resp = sent ? MiniJson.obj("ok", true) : MiniJson.obj("ok", false, "error", "发送失败");
                    }
                }
            }
        }
        sendJson(socket, status, resp);
    }

    private void closeRoomLocked(Room r, String reason) {
        if (rooms.remove(r.id) == null) return;
        for (Member m : r.members.values()) {
            SseClient mc = clients.get(m.cid);
            if (mc != null && r.id.equals(mc.roomId)) { mc.mid = null; mc.roomId = null; }
            emitLocked(m.cid, "roomClosed", MiniJson.obj("roomId", r.id, "reason", reason));
        }
        for (Pending p : r.pending) {
            joinRejectedQuiet(p, r.id, reason);
        }
        SseClient hc = clients.get(r.hostCid);
        if (hc != null && r.id.equals(hc.roomId)) { hc.host = false; hc.roomId = null; }
        emitLocked(r.hostCid, "roomClosed", MiniJson.obj("roomId", r.id, "reason", reason));
        broadcastRoomsLocked();
    }

    private void joinRejectedQuiet(Pending p, String roomId, String why) {
        String reason = "replaced".equals(why) ? "原房间已被新房主房间替换" : ("host-left".equals(why) ? "房主已离开，房间已关闭" : "房间已关闭");
        emitLocked(p.cid, "joinRejected", MiniJson.obj("reqId", p.reqId, "reason", reason));
    }

    private void sweepSafe() {
        try { sweep(); } catch (Exception e) { log("定时清理异常：" + safeMsg(e)); }
    }

    private void sweep() {
        synchronized (lock) {
            long now = System.currentTimeMillis();
            List<Room> deadRooms = new ArrayList<>();
            for (Room r : rooms.values()) {
                if (r.hostOfflineAt > 0 && now - r.hostOfflineAt > HOST_GRACE_MS) deadRooms.add(r);
            }
            for (Room r : deadRooms) {
                log("房主离线超时，关闭房间 " + r.id);
                closeRoomLocked(r, "host-timeout");
            }
            for (Room r : rooms.values()) {
                boolean changed = false;
                Iterator<Pending> it = r.pending.iterator();
                while (it.hasNext()) {
                    Pending p = it.next();
                    if (now - p.at > PENDING_TTL_MS) {
                        it.remove();
                        changed = true;
                        emitLocked(p.cid, "joinRejected", MiniJson.obj("reqId", p.reqId, "reason", "申请已超时，请重新申请"));
                    }
                }
                if (changed) {
                    broadcastRoomStateToHostLocked(r);
                    broadcastRoomsLocked();
                }
            }
        }
    }

    /* ====================== 工具函数 ====================== */

    private static String urlDecode(String s) {
        try { return URLDecoder.decode(s, "UTF-8"); }
        catch (Exception e) { return s; }
    }

    private static String safeMsg(Throwable e) {
        return e == null ? "未知错误" : (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }

    private static void closeQuietly(Closeable c) {
        try { if (c != null) c.close(); } catch (IOException ignored) {}
    }
}
