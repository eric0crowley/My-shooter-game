package com.rageoffight.game;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.lang.reflect.Method;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(
    name = "LanMultiplayer",
    permissions = {
        @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera")
    }
)
public class LanMultiplayerPlugin extends Plugin {

    private static final int DEFAULT_PORT = 24180;
    private static final int MAX_PLAYERS = 11; // 1 host + 11 guests = 12 total, matching server/rooms.mjs MAX_PEERS
    private static final int MAX_MESSAGE_CHARS = 24 * 1024;

    private final ExecutorService io = Executors.newCachedThreadPool();
    private final Map<String, Peer> peers = new ConcurrentHashMap<>();
    private final AtomicInteger peerSequence = new AtomicInteger(1);
    private volatile ServerSocket serverSocket;
    private volatile Socket clientSocket;
    private volatile PrintWriter clientWriter;
    private volatile boolean hostMode;

    @PluginMethod
    public void getPreflight(PluginCall call) {
        call.resolve(buildNetworkSnapshot());
    }

    @PluginMethod
    public void requestCameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("state", "granted");
            call.resolve(out);
            return;
        }
        requestPermissionForAlias("camera", call, "cameraPermsCallback");
    }

    @PermissionCallback
    private void cameraPermsCallback(PluginCall call) {
        PermissionState state = getPermissionState("camera");
        JSObject out = new JSObject();
        out.put("granted", state == PermissionState.GRANTED);
        out.put("state", state != null ? state.toString().toLowerCase() : "prompt");
        call.resolve(out);
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    intent = new Intent(Settings.Panel.ACTION_WIFI);
                } else {
                    intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
                }
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                try {
                    getActivity().startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS));
                    call.resolve();
                } catch (Exception e2) {
                    call.reject("باز کردن تنظیمات وای‌فای ممکن نشد.", e2);
                }
            }
        });
    }

    @PluginMethod
    public void openHotspotSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Intent[] candidates = new Intent[] {
                new Intent().setClassName("com.android.settings", "com.android.settings.TetherSettings"),
                new Intent().setClassName("com.android.settings", "com.android.settings.wifi.tether.WifiTetherSettingsActivity"),
                new Intent(Settings.ACTION_WIRELESS_SETTINGS),
                new Intent(Settings.ACTION_SETTINGS)
            };
            for (Intent intent : candidates) {
                try {
                    if (intent.resolveActivity(getContext().getPackageManager()) != null) {
                        getActivity().startActivity(intent);
                        call.resolve();
                        return;
                    }
                } catch (Exception ignored) {}
            }
            call.reject("باز کردن تنظیمات هات‌اسپات ممکن نشد.");
        });
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getContext().getPackageName(), null)
                );
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject("باز کردن تنظیمات برنامه ممکن نشد.", e);
            }
        });
    }

    @PluginMethod
    public void startHost(PluginCall call) {
        final int port = call.getInt("port", DEFAULT_PORT);
        if (port < 1024 || port > 65535) {
            call.reject("پورت باید بین ۱۰۲۴ و ۶۵۵۳۵ باشد.");
            return;
        }
        if (clientSocket != null && !clientSocket.isClosed()) {
            closeClient();
        }
        if (serverSocket != null && !serverSocket.isClosed()) {
            JSObject existing = buildNetworkSnapshot();
            existing.put("address", existing.getString("bestAddress", "127.0.0.1"));
            existing.put("port", serverSocket.getLocalPort());
            existing.put("maxPlayers", MAX_PLAYERS + 1);
            call.resolve(existing);
            return;
        }

        io.execute(() -> {
            ServerSocket server = null;
            try {
                server = new ServerSocket();
                server.setReuseAddress(true);
                server.bind(new InetSocketAddress("0.0.0.0", port), MAX_PLAYERS);
                serverSocket = server;
                hostMode = true;
                final ServerSocket activeServer = server;
                io.execute(() -> acceptClients(activeServer));

                JSObject result = buildNetworkSnapshot();
                result.put("address", result.getString("bestAddress", "127.0.0.1"));
                result.put("port", server.getLocalPort());
                result.put("maxPlayers", MAX_PLAYERS + 1);
                call.resolve(result);
            } catch (Exception error) {
                if (server != null) {
                    try { server.close(); } catch (Exception ignored) {}
                }
                serverSocket = null;
                hostMode = false;
                call.reject("شروع میزبان شبکهٔ محلی ممکن نشد. هات‌اسپات یا وای‌فای را بررسی کن.", error);
            }
        });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        final String host = call.getString("host");
        final int port = call.getInt("port", DEFAULT_PORT);
        if (host == null || host.trim().isEmpty()) {
            call.reject("نشانی میزبان را وارد کن.");
            return;
        }
        if (port < 1024 || port > 65535) {
            call.reject("پورت باید بین ۱۰۲۴ و ۶۵۵۳۵ باشد.");
            return;
        }
        if (serverSocket != null && !serverSocket.isClosed()) {
            closeHost();
        }
        if (clientSocket != null && !clientSocket.isClosed()) {
            closeClient();
        }

        io.execute(() -> {
            Socket socket = new Socket();
            try {
                socket.connect(new InetSocketAddress(host.trim(), port), 7000);
                socket.setTcpNoDelay(true);
                socket.setKeepAlive(true);
                PrintWriter writer = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
                clientSocket = socket;
                clientWriter = writer;
                hostMode = false;

                JSObject result = buildNetworkSnapshot();
                result.put("host", host.trim());
                result.put("port", port);
                result.put("address", result.getString("bestAddress", "127.0.0.1"));
                call.resolve(result);
                notifyListeners("connected", result);
                io.execute(() -> readClient(socket));
            } catch (Exception error) {
                try { socket.close(); } catch (Exception ignored) {}
                clientSocket = null;
                clientWriter = null;
                call.reject("اتصال برقرار نشد. مطمئن شو به وای‌فای میزبان وصلی و میزبان بازی را باز گذاشته است.", error);
            }
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        JSObject message = call.getObject("message");
        if (message == null) {
            call.reject("پیام شبکه خالی است.");
            return;
        }
        String json = message.toString();
        if (json.length() > MAX_MESSAGE_CHARS) {
            call.reject("پیام شبکه بیش از حد بزرگ است.");
            return;
        }

        if (hostMode) {
            int sent = 0;
            for (Peer peer : new ArrayList<>(peers.values())) {
                if (peer.send(json)) sent++;
            }
            JSObject result = new JSObject();
            result.put("recipients", sent);
            call.resolve(result);
            return;
        }

        PrintWriter writer = clientWriter;
        if (writer == null || clientSocket == null || clientSocket.isClosed()) {
            call.reject("به میزبان شبکه متصل نیستی.");
            return;
        }
        synchronized (writer) {
            writer.println(json);
            if (writer.checkError()) {
                call.reject("ارسال پیام شبکه ناموفق بود.");
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void sendTo(PluginCall call) {
        final String peerId = call.getString("peerId");
        final JSObject message = call.getObject("message");
        if (!hostMode || peerId == null || message == null) {
            call.reject("ارسال مستقیم فقط از میزبان به بازیکن متصل ممکن است.");
            return;
        }
        String json = message.toString();
        if (json.length() > MAX_MESSAGE_CHARS) {
            call.reject("پیام شبکه بیش از حد بزرگ است.");
            return;
        }
        Peer peer = peers.get(peerId);
        if (peer == null || !peer.send(json)) {
            call.reject("این بازیکن دیگر متصل نیست.");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void stopHost(PluginCall call) {
        closeHost();
        call.resolve();
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        closeClient();
        call.resolve();
    }

    @PluginMethod
    public void disconnectPeer(PluginCall call) {
        final String peerId = call.getString("peerId");
        if (hostMode && peerId != null) {
            Peer peer = peers.remove(peerId);
            if (peer != null) peer.close();
        }
        call.resolve();
    }

    private void acceptClients(ServerSocket server) {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                socket.setTcpNoDelay(true);
                socket.setKeepAlive(true);
                if (peers.size() >= MAX_PLAYERS + 1) {
                    try { socket.close(); } catch (Exception ignored) {}
                    continue;
                }
                String id = "peer-" + peerSequence.getAndIncrement() + "-" + UUID.randomUUID().toString().substring(0, 6);
                Peer peer = new Peer(id, socket);
                peers.put(id, peer);
                JSObject event = new JSObject();
                event.put("peerId", id);
                event.put("address", socket.getInetAddress().getHostAddress());
                notifyListeners("peerConnected", event);
                io.execute(() -> readPeer(peer));
            } catch (Exception error) {
                if (!server.isClosed()) notifyError("پذیرش بازیکن شبکه ناموفق بود.");
                break;
            }
        }
    }

    private void readPeer(Peer peer) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(peer.socket.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = LimitedLineReader.readLine(reader, MAX_MESSAGE_CHARS)) != null) {
                dispatchMessage(line, peer.id);
            }
        } catch (Exception ignored) {
            // The peer-disconnected event below carries the useful state to JS.
        } finally {
            peers.remove(peer.id);
            peer.close();
            JSObject event = new JSObject();
            event.put("peerId", peer.id);
            notifyListeners("peerDisconnected", event);
        }
    }

    private void readClient(Socket socket) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = LimitedLineReader.readLine(reader, MAX_MESSAGE_CHARS)) != null) {
                dispatchMessage(line, null);
            }
        } catch (Exception ignored) {
            // A connection-lost event is emitted in finally.
        } finally {
            if (clientSocket == socket) {
                clientSocket = null;
                clientWriter = null;
                JSObject event = new JSObject();
                event.put("reason", "connection-closed");
                notifyListeners("disconnected", event);
            }
            try { socket.close(); } catch (Exception ignored) {}
        }
    }

    private void dispatchMessage(String line, String peerId) {
        try {
            JSObject envelope = new JSObject();
            envelope.put("message", new JSObject(line));
            if (peerId != null) envelope.put("peerId", peerId);
            notifyListeners("message", envelope);
        } catch (Exception ignored) {
            // Ignore malformed packets; the stream remains usable for later messages.
        }
    }

    private void closeHost() {
        hostMode = false;
        ServerSocket server = serverSocket;
        serverSocket = null;
        if (server != null) {
            try { server.close(); } catch (Exception ignored) {}
        }
        for (Peer peer : new ArrayList<>(peers.values())) {
            peers.remove(peer.id);
            peer.close();
        }
    }

    private void closeClient() {
        Socket socket = clientSocket;
        clientSocket = null;
        clientWriter = null;
        if (socket != null) {
            try { socket.close(); } catch (Exception ignored) {}
        }
        hostMode = false;
    }

    private boolean isCellularInterface(String name) {
        return name.startsWith("rmnet")
            || name.startsWith("v4-rmnet")
            || name.startsWith("ccmni")
            || name.startsWith("pdp")
            || name.startsWith("tun")
            || name.startsWith("dummy")
            || name.startsWith("clat");
    }

    private boolean isHotspotInterface(String name, String ip) {
        if (name.startsWith("ap") || name.startsWith("swlan") || name.startsWith("softap")
            || name.startsWith("tether") || name.startsWith("rndis") || name.startsWith("wl0")) {
            return true;
        }
        if ((name.equals("wlan1") || name.equals("wlan2")) && ip.startsWith("192.168.")) return true;
        return ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.") || ip.startsWith("192.168.49.");
    }

    private boolean isWifiApEnabled(WifiManager wifiManager) {
        if (wifiManager == null) return false;
        try {
            Method method = wifiManager.getClass().getDeclaredMethod("isWifiApEnabled");
            method.setAccessible(true);
            Object val = method.invoke(wifiManager);
            return Boolean.TRUE.equals(val);
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isWifiTransportActive() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network active = cm.getActiveNetwork();
            if (active != null) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return true;
            }
            for (Network net : cm.getAllNetworks()) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    private JSObject buildNetworkSnapshot() {
        String hotspotAddress = null;
        String wifiAddress = null;
        List<String> fallback = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface nif = interfaces.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName() != null ? nif.getName().toLowerCase() : "";
                if (isCellularInterface(name)) continue;
                Enumeration<InetAddress> addresses = nif.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    InetAddress addr = addresses.nextElement();
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress() || !addr.isSiteLocalAddress()) continue;
                    String ip = addr.getHostAddress();
                    if (isHotspotInterface(name, ip)) {
                        if (hotspotAddress == null) hotspotAddress = ip;
                    } else if (name.startsWith("wlan") || name.startsWith("wifi")) {
                        if (wifiAddress == null) wifiAddress = ip;
                    } else {
                        fallback.add(ip);
                    }
                }
            }
        } catch (Exception ignored) {}

        WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        boolean wifiEnabled = wm != null && wm.isWifiEnabled();
        boolean apReflect = isWifiApEnabled(wm);
        boolean hotspotEnabled = apReflect || hotspotAddress != null;
        boolean wifiConnected = isWifiTransportActive() || wifiAddress != null;
        String bestAddress = hotspotAddress != null ? hotspotAddress
            : (wifiAddress != null ? wifiAddress : (!fallback.isEmpty() ? fallback.get(0) : "127.0.0.1"));

        JSObject out = new JSObject();
        out.put("wifiEnabled", wifiEnabled);
        out.put("wifiConnected", wifiConnected);
        out.put("hotspotEnabled", hotspotEnabled);
        out.put("hotspotAddress", hotspotAddress);
        out.put("wifiAddress", wifiAddress);
        out.put("bestAddress", bestAddress);
        PermissionState camState = getPermissionState("camera");
        out.put("cameraPermission", camState != null ? camState.toString().toLowerCase() : "prompt");
        return out;
    }

    private void notifyError(String message) {
        JSObject event = new JSObject();
        event.put("message", message);
        notifyListeners("error", event);
    }

    @Override
    protected void handleOnDestroy() {
        closeHost();
        closeClient();
        io.shutdownNow();
        super.handleOnDestroy();
    }

    private static final class Peer {
        final String id;
        final Socket socket;
        private final PrintWriter writer;

        Peer(String id, Socket socket) throws Exception {
            this.id = id;
            this.socket = socket;
            this.writer = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
        }

        boolean send(String json) {
            if (socket.isClosed()) return false;
            synchronized (writer) {
                writer.println(json);
                return !writer.checkError();
            }
        }

        void close() {
            try { socket.close(); } catch (Exception ignored) {}
        }
    }
}
