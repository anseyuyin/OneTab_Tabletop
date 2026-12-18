package com.onetab.lansignal;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;

/** 获取本机当前可用的局域网 IPv4 地址（WiFi / 热点 / 有线），供页面地址与二维码使用。 */
final class NetUtils {
    private NetUtils() {}

    static List<String> lanIps() {
        List<String> preferred = new ArrayList<>();
        List<String> other = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> nis = NetworkInterface.getNetworkInterfaces();
            while (nis != null && nis.hasMoreElements()) {
                NetworkInterface ni = nis.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName() == null ? "" : ni.getName().toLowerCase();
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("dummy") || name.startsWith("v4-")) continue;
                boolean pref = name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan") || name.startsWith("p2p") || name.startsWith("eth") || name.startsWith("en") || name.startsWith("wl");
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress() || !a.isSiteLocalAddress()) continue;
                    String ip = a.getHostAddress();
                    if (ip == null) continue;
                    if (pref && !preferred.contains(ip)) preferred.add(ip);
                    else if (!other.contains(ip)) other.add(ip);
                }
            }
        } catch (Exception ignored) {}
        List<String> out = new ArrayList<>();
        out.addAll(preferred);
        for (String ip : other) if (!out.contains(ip)) out.add(ip);
        // 热点场景常见 192.168.43.x / 192.168.137.x / 172.20.10.x，优先展示（简单插入排序，避免匿名内部类）
        for (int i = 0; i < out.size(); i++) {
            for (int j = i + 1; j < out.size(); j++) {
                if (scoreIp(out.get(j)) > scoreIp(out.get(i))) {
                    String tmp = out.get(i); out.set(i, out.get(j)); out.set(j, tmp);
                }
            }
        }
        return out;
    }

    private static int scoreIp(String ip) {
        if (ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.") || ip.startsWith("172.20.10.")) return 2;
        if (ip.startsWith("192.168.")) return 1;
        return 0;
    }

    static String primaryIp() {
        List<String> ips = lanIps();
        return ips.isEmpty() ? "" : ips.get(0);
    }
}
