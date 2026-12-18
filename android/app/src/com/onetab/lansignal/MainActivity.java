package com.onetab.lansignal;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** 信令服务手机的本地控制台：显示地址、二维码、运行状态与房间/页面数量。 */
public class MainActivity extends Activity implements Runnable {
    private static final int C_BG = 0xFF070C15;
    private static final int C_CARD = 0xFF101A2B;
    private static final int C_LINE = 0xFF1E2F47;
    private static final int C_TEXT = 0xFFE7EEF9;
    private static final int C_MUTED = 0xFF8EA3BF;
    private static final int C_DIM = 0xFF5C708C;
    private static final int C_ACC = 0xFF4CC2FF;
    private static final int C_GOOD = 0xFF38D6A4;
    private static final int C_BAD = 0xFFFF6F7D;
    private static final int C_WARN = 0xFFF2B350;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView statusText, urlText, noteText, statsText, ipsText, logText;
    private ImageView qrImage;
    private Button btnToggle, btnCopy, btnWifi;
    private View statusDot;
    private String currentUrl = "";
    private String lastQrUrl = "";
    private final Runnable ticker = this;

    @Override
    public void run() {
        refreshUi();
        handler.postDelayed(this, 1000L);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(C_BG);
            getWindow().setNavigationBarColor(C_BG);
        }
        buildUi();
        startServiceCompat();
        handler.post(ticker);
    }

    private void startServiceCompat() {
        Intent i = new Intent(this, SignalService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(i);
            else startService(i);
        } catch (Exception e) {
            toast("启动服务失败：" + e.getMessage());
        }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private GradientDrawable rounded(int fill, int stroke, float radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(radiusDp));
        if (stroke != 0) g.setStroke(Math.max(1, dp(1)), stroke);
        return g;
    }

    private TextView text(String s, float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setLineSpacing(dp(3), 1f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, int bg, int fg, int stroke) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        b.setTextColor(fg);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setBackground(rounded(bg, stroke, 11));
        b.setPadding(dp(14), dp(8), dp(14), dp(8));
        b.setMinHeight(dp(42));
        b.setStateListAnimator(null);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) b.setBackgroundTintList(null);
        return b;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(15), dp(14), dp(15), dp(14));
        c.setBackground(rounded(C_CARD, C_LINE, 15));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        c.setLayoutParams(lp);
        return c;
    }

    private void buildUi() {
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(C_BG);
        sv.setFillViewport(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(18), dp(20), dp(18), dp(28));
        sv.addView(root);

        TextView title = text("局域联机信令", 25, C_TEXT, true);
        root.addView(title);
        TextView sub = text("给同一 WiFi 下的浏览器页面提供房间发现与 WebRTC 握手信令。页面由本机托管，其他设备扫码打开即可；计分 / 压测数据仍走设备间 P2P，不经过本机。", 12.5f, C_MUTED, false);
        sub.setPadding(0, dp(6), 0, dp(2));
        root.addView(sub);

        // 状态卡片
        LinearLayout sc = card();
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        statusDot = new View(this);
        int dotSize = dp(10);
        row.addView(statusDot, new LinearLayout.LayoutParams(dotSize, dotSize));
        ((LinearLayout.LayoutParams) statusDot.getLayoutParams()).rightMargin = dp(8);
        statusText = text("正在启动服务…", 14.5f, C_TEXT, true);
        row.addView(statusText);
        sc.addView(row);

        urlText = text("", 20, 0xFFEAF6FF, true);
        urlText.setTypeface(Typeface.MONOSPACE);
        urlText.setTextIsSelectable(true);
        urlText.setPadding(0, dp(10), 0, dp(2));
        sc.addView(urlText);

        noteText = text("", 12, C_MUTED, false);
        sc.addView(noteText);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setPadding(0, dp(10), 0, 0);
        btnCopy = button("复制地址", 0xFF16283F, C_TEXT, C_LINE);
        btnToggle = button("停止服务", 0xFF16283F, C_TEXT, C_LINE);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        blp.rightMargin = dp(8);
        btnRow.addView(btnCopy, blp);
        btnRow.addView(btnToggle, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        sc.addView(btnRow);

        btnWifi = button("打开 WiFi 设置", 0xFF16283F, 0xFF9FDCFF, C_LINE);
        btnWifi.setVisibility(View.GONE);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        wlp.topMargin = dp(8);
        sc.addView(btnWifi, wlp);
        root.addView(sc);

        // 二维码卡片
        LinearLayout qc = card();
        TextView qh = text("用另一台设备扫码打开页面", 13.5f, 0xFFD6E6FB, true);
        qc.addView(qh);
        qrImage = new ImageView(this);
        qrImage.setAdjustViewBounds(true);
        qrImage.setScaleType(ImageView.ScaleType.FIT_CENTER);
        qrImage.setBackgroundColor(Color.WHITE);
        int qs = dp(248);
        LinearLayout.LayoutParams qlp = new LinearLayout.LayoutParams(qs, qs);
        qlp.gravity = Gravity.CENTER_HORIZONTAL;
        qlp.topMargin = dp(10);
        qc.addView(qrImage, qlp);
        ipsText = text("", 11.5f, C_DIM, false);
        ipsText.setGravity(Gravity.CENTER_HORIZONTAL);
        ipsText.setPadding(0, dp(8), 0, 0);
        qc.addView(ipsText);
        root.addView(qc);

        // 使用说明
        LinearLayout ic = card();
        statsText = text("", 13, 0xFFCFE2F7, true);
        ic.addView(statsText);
        TextView steps = text(
                "① 让要联机的手机 / 平板 / 电脑连接与本机相同的 WiFi（或连接本机热点）。\n" +
                "② 用对方设备的系统相机 / 浏览器扫上方二维码，打开测试页（或手动输入地址）。\n" +
                "③ 房主在页面点「创建房间（成为房主）」；其他设备页面会自动列出房间，点「申请加入」。\n" +
                "④ 房主点「允许」后自动完成 WebRTC 握手；成员刷新页面 / 断线会自动重连。",
                12.5f, 0xFFAEBDD6, false);
        steps.setPadding(0, dp(8), 0, 0);
        ic.addView(steps);
        TextView warn = text(
                "注意：部分手机热点的“客户端隔离 / AP 隔离”会阻断设备互访，请在热点设置中关闭；本 App 仅用于可信局域网测试，不含加密与鉴权，请勿在公共 WiFi 下开放。",
                11.5f, C_DIM, false);
        warn.setPadding(0, dp(10), 0, 0);
        ic.addView(warn);
        root.addView(ic);

        // 日志
        LinearLayout lc = card();
        TextView lh = text("服务日志", 12.5f, C_MUTED, true);
        lc.addView(lh);
        logText = text("", 11, 0xFF7E96B5, false);
        logText.setTypeface(Typeface.MONOSPACE);
        logText.setPadding(0, dp(6), 0, 0);
        lc.addView(logText);
        root.addView(lc);

        TextView foot = text("v1.0.0 · 纯局域网 · 无外网请求", 11, C_DIM, false);
        foot.setGravity(Gravity.CENTER_HORIZONTAL);
        foot.setPadding(0, dp(16), 0, 0);
        root.addView(foot);

        btnCopy.setOnClickListener(v -> {
            if (TextUtils.isEmpty(currentUrl)) { toast("还没有可用地址"); return; }
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("信令地址", currentUrl));
                toast("地址已复制");
            }
        });
        btnToggle.setOnClickListener(v -> {
            if (SignalService.isRunning()) {
                stopService(new Intent(this, SignalService.class));
                toast("信令服务已停止");
            } else {
                startServiceCompat();
                toast("正在启动信令服务…");
            }
            handler.postDelayed(this::refreshUi, 400L);
        });
        btnWifi.setOnClickListener(v -> {
            try { startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS)); }
            catch (Exception e) { toast("无法打开 WiFi 设置"); }
        });
        setContentView(sv);
    }

    private Bitmap makeQr(String text) {
        try {
            int size = 720;
            Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.MARGIN, 2);
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
            BitMatrix m = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, hints);
            int w = m.getWidth(), h = m.getHeight();
            int[] px = new int[w * h];
            for (int y = 0; y < h; y++) {
                int off = y * w;
                for (int x = 0; x < w; x++) px[off + x] = m.get(x, y) ? 0xFF000000 : 0xFFFFFFFF;
            }
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            bmp.setPixels(px, 0, w, 0, 0, w, h);
            return bmp;
        } catch (Exception e) {
            return null;
        }
    }

    private void refreshUi() {
        boolean running = SignalService.isRunning();
        int port = SignalService.activePort();
        List<String> ips = NetUtils.lanIps();
        String ip = ips.isEmpty() ? "" : ips.get(0);
        boolean hasUrl = running && port > 0 && !ip.isEmpty();
        String url = hasUrl ? ("http://" + ip + ":" + port + "/") : "";

        int dotColor = running ? C_GOOD : C_BAD;
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL);
        dot.setColor(dotColor);
        statusDot.setBackground(dot);
        statusText.setText(running ? ("服务运行中 · 端口 " + port) : "服务已停止");
        btnToggle.setText(running ? "停止服务" : "启动服务");

        if (hasUrl) {
            currentUrl = url;
            urlText.setText(url);
            noteText.setText("其他设备打开上面的地址即可自动发现本页；点击下方二维码卡片可放大查看。");
        } else if (!running) {
            currentUrl = "";
            urlText.setText(SignalService.getLastError().isEmpty() ? "服务未运行" : ("启动失败：" + SignalService.getLastError()));
            noteText.setText("点击「启动服务」重试；若提示端口被占用，请检查是否有其他程序占用 8765–8776。");
        } else if (ip.isEmpty()) {
            currentUrl = "";
            urlText.setText("未连接 WiFi / 热点");
            noteText.setText("请先连接 WiFi，或开启个人热点让其他设备连接；本页会自动刷新地址。");
        } else {
            currentUrl = "";
            urlText.setText("等待端口信息…");
        }
        btnCopy.setEnabled(hasUrl);
        btnCopy.setAlpha(hasUrl ? 1f : 0.45f);
        btnWifi.setVisibility(ip.isEmpty() ? View.VISIBLE : View.GONE);

        if (hasUrl) {
            currentUrl = url;
            if (!url.equals(lastQrUrl)) {
                Bitmap bmp = makeQr(url);
                qrImage.setImageBitmap(bmp);
                lastQrUrl = bmp == null ? "" : url;
                if (bmp == null) noteText.setText("二维码生成失败，请让其他设备手动输入上方地址。");
            }
            qrImage.setVisibility(View.VISIBLE);
        } else {
            currentUrl = "";
            if (!lastQrUrl.isEmpty()) { qrImage.setImageBitmap(null); lastQrUrl = ""; }
            qrImage.setVisibility(View.INVISIBLE);
        }
        if (ips.size() > 1) {
            StringBuilder sb = new StringBuilder("本机局域网地址：");
            for (int i = 0; i < ips.size(); i++) { if (i > 0) sb.append(" / "); sb.append(ips.get(i)); }
            ipsText.setText(sb.toString());
        } else if (ips.isEmpty()) {
            ipsText.setText("未找到局域网 IPv4 地址（请连接 WiFi 或开启热点）");
        } else {
            ipsText.setText("当前地址 " + ip + " · 其他设备需与本机在同一 WiFi / 热点");
        }

        if (running) {
            statsText.setText("房间 " + SignalService.roomCount() + " 个 · 在线页面连接 " + SignalService.clientCount() + " 个");
        } else {
            statsText.setText("信令服务已停止");
        }

        String[] logs = SignalService.recentLogs();
        StringBuilder lb = new StringBuilder();
        int from = Math.max(0, logs.length - 6);
        for (int i = from; i < logs.length; i++) { if (lb.length() > 0) lb.append('\n'); lb.append(logs[i]); }
        logText.setText(lb.length() > 0 ? lb.toString() : "（暂无日志）");
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshUi();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
