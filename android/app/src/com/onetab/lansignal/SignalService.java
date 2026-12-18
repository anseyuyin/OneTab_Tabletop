package com.onetab.lansignal;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import com.onetab.lansignal.core.SignalServer;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.Iterator;

/** 前台服务：让信令 HTTP + SSE 服务在 App 退到后台后仍尽量存活。 */
public class SignalService extends Service {
    public static final int BASE_PORT = 8765;
    private static final int PORT_TRIES = 12;
    private static final String CHANNEL_ID = "lansignal_srv";
    private static final int NOTIFY_ID = 20261;

    private static volatile boolean running = false;
    private static volatile int activePort = 0;
    private static volatile SignalServer activeServer = null;
    private static volatile String lastError = "";
    private static final ArrayDeque<String> RECENT_LOGS = new ArrayDeque<>();

    private SignalServer server;
    private PowerManager.WakeLock wakeLock;

    public static boolean isRunning() { return running; }
    public static int activePort() { return activePort; }
    public static String getLastError() { return lastError; }
    public static int roomCount() { SignalServer s = activeServer; return s == null ? 0 : s.roomCount(); }
    public static int clientCount() { SignalServer s = activeServer; return s == null ? 0 : s.clientCount(); }
    public static synchronized String[] recentLogs() {
        String[] out = new String[RECENT_LOGS.size()];
        int i = 0;
        for (Iterator<String> it = RECENT_LOGS.iterator(); it.hasNext(); ) out[i++] = it.next();
        return out;
    }
    private static synchronized void pushLog(String line) {
        RECENT_LOGS.addLast(line);
        while (RECENT_LOGS.size() > 24) RECENT_LOGS.removeFirst();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        startForeground(NOTIFY_ID, buildNotification(activePort > 0 ? activePort : BASE_PORT));
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lansignal:server");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } catch (Exception ignored) {}
        startServerIfNeeded();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startServerIfNeeded();
        return START_STICKY;
    }

    private synchronized void startServerIfNeeded() {
        if (server != null) return;
        String err = "";
        try {
            byte[] html = readAsset("lab.html");
            if (html.length < 1000) throw new IllegalStateException("页面资源缺失");
            for (int i = 0; i < PORT_TRIES; i++) {
                int p = BASE_PORT + i;
                try {
                    SignalServer s = new SignalServer(p, html, "局域联机信令", line -> pushLog(line));
                    s.start();
                    server = s;
                    activeServer = s;
                    activePort = s.getPort();
                    running = true;
                    lastError = "";
                    pushLog("服务已启动：http://<本机IP>:" + activePort + "/");
                    updateNotification();
                    return;
                } catch (java.io.IOException bindErr) {
                    err = bindErr.getMessage() == null ? "端口被占用" : bindErr.getMessage();
                }
            }
            throw new IllegalStateException("端口 " + BASE_PORT + "-" + (BASE_PORT + PORT_TRIES - 1) + " 均无法绑定：" + err);
        } catch (Exception e) {
            running = false;
            activePort = 0;
            lastError = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            pushLog("启动失败：" + lastError);
        }
    }

    private byte[] readAsset(String name) throws Exception {
        InputStream in = getAssets().open(name);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            try { in.close(); } catch (Exception ignored) {}
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "联机信令服务", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("保持局域网信令服务运行");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(int port) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, piFlags);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b = new Notification.Builder(this, CHANNEL_ID);
        else b = new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat_signal)
                .setContentTitle("局域联机信令运行中")
                .setContentText("端口 " + port + " · 点击查看地址与二维码")
                .setContentIntent(pi)
                .setOngoing(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            b.setCategory(Notification.CATEGORY_SERVICE);
        }
        return b.build();
    }

    private void updateNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIFY_ID, buildNotification(activePort > 0 ? activePort : BASE_PORT));
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        running = false;
        activeServer = null;
        if (server != null) {
            try { server.stop(); } catch (Exception ignored) {}
            server = null;
        }
        if (wakeLock != null) {
            try { if (wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) {}
            wakeLock = null;
        }
        activePort = 0;
        try { stopForeground(true); } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
