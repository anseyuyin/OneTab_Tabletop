package com.onetab.lansignal.core;

import java.io.File;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Enumeration;

/** 桌面联调入口：用本机 JVM 运行同一套信令内核（不依赖 Android），便于自动化测试。 */
public final class DesktopMain {
    public static void main(String[] args) throws Exception {
        int port = 8765;
        String htmlPath = "tools/lan_webrtc_lab.html";
        for (int i = 0; i < args.length; i++) {
            if ("--port".equals(args[i]) && i + 1 < args.length) port = Integer.parseInt(args[++i]);
            else if ("--html".equals(args[i]) && i + 1 < args.length) htmlPath = args[++i];
        }
        byte[] html = Files.readAllBytes(new File(htmlPath).toPath());
        SignalServer server = new SignalServer(port, html, "桌面调试信令", line -> System.out.println("[signal] " + line));
        server.start();
        System.out.println("LISTENING " + localIp() + ":" + server.getPort());
        System.out.flush();
        Runtime.getRuntime().addShutdownHook(new Thread(server::stop));
        Thread.sleep(Long.MAX_VALUE);
    }

    private static String localIp() {
        try {
            String fallback = null;
            Enumeration<NetworkInterface> nis = NetworkInterface.getNetworkInterfaces();
            while (nis != null && nis.hasMoreElements()) {
                NetworkInterface ni = nis.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress()) continue;
                    if (a.isSiteLocalAddress()) {
                        if (ni.getName().startsWith("wlan") || ni.getName().startsWith("en") || ni.getName().startsWith("eth")) return a.getHostAddress();
                        if (fallback == null) fallback = a.getHostAddress();
                    }
                }
            }
            if (fallback != null) return fallback;
        } catch (Exception ignored) {}
        return "127.0.0.1";
    }
}
