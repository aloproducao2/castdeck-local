// SPDX-License-Identifier: AGPL-3.0-or-later
// Bridge nativo Android Miracast (Wi-Fi Direct WFD + RTSP M1-M7 + RTP->MPEG-TS) para o CastDeck Local.

using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Windows.Devices.Enumeration;
using Windows.Devices.WiFiDirect;
using Windows.Media.Miracast;
using Windows.Storage.Streams;

namespace CastDeckMiracast;

internal static class Program
{
    private static readonly object JsonLock = new();

    private static void EmitJson(object payload)
    {
        lock (JsonLock)
        {
            Console.WriteLine(JsonSerializer.Serialize(payload));
            Console.Out.Flush();
        }
    }

    public static async Task<int> Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        if (args.Length == 0 || args[0] == "check")
        {
            return await RunCheckAsync();
        }

        if (args[0] == "capture")
        {
            int videoPort = 43100;
            int audioPort = 43101;
            int width = 1280;
            int height = 720;
            int fps = 30;
            int capParentPid = 0;
            bool launch = false;
            bool keepBehind = false;
            bool closeOnStop = false;
            IntPtr forcedHwnd = IntPtr.Zero;

            for (int i = 1; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--video-port" when i + 1 < args.Length:
                        if (int.TryParse(args[++i], out var vp)) videoPort = vp;
                        break;
                    case "--audio-port" when i + 1 < args.Length:
                        if (int.TryParse(args[++i], out var ap)) audioPort = ap;
                        break;
                    case "--width" when i + 1 < args.Length:
                        if (int.TryParse(args[++i], out var cw)) width = Math.Clamp(cw, 320, 3840);
                        break;
                    case "--height" when i + 1 < args.Length:
                        if (int.TryParse(args[++i], out var ch)) height = Math.Clamp(ch, 240, 2160);
                        break;
                    case "--fps" when i + 1 < args.Length:
                        if (int.TryParse(args[++i], out var cf)) fps = Math.Clamp(cf, 5, 60);
                        break;
                    case "--parent-pid" when i + 1 < args.Length:
                        if (int.TryParse(args[++i], out var pp)) capParentPid = pp;
                        break;
                    case "--hwnd" when i + 1 < args.Length:
                        if (long.TryParse(args[++i], out var hw)) forcedHwnd = new IntPtr(hw);
                        break;
                    case "--launch":
                        launch = true;
                        break;
                    case "--keep-behind":
                        keepBehind = true;
                        break;
                    case "--close-on-stop":
                        closeOnStop = true;
                        break;
                }
            }
            return await WindowsCaptureEngine.RunCaptureAsync(
                videoPort, audioPort, width, height, fps, capParentPid, launch, keepBehind, closeOnStop, forcedHwnd, EmitJson);
        }

        string name = "CastDeck Android";
        string pin = "";
        int rtspPort = 7236;
        int rtpPort = 19000;
        string tsUdp = "127.0.0.1:42000";
        bool noP2p = false;
        bool useWfdIe = false;
        int parentPid = 0;

        for (int i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--name" when i + 1 < args.Length:
                    if (!string.IsNullOrWhiteSpace(args[++i])) name = args[i].Trim();
                    break;
                case "--pin" when i + 1 < args.Length:
                    pin = args[++i].Trim();
                    break;
                case "--rtsp-port" when i + 1 < args.Length:
                    if (int.TryParse(args[++i], out var rp)) rtspPort = rp;
                    break;
                case "--rtp-port" when i + 1 < args.Length:
                    if (int.TryParse(args[++i], out var up)) rtpPort = up;
                    break;
                case "--ts-udp" when i + 1 < args.Length:
                    tsUdp = args[++i].Trim();
                    break;
                case "--parent-pid" when i + 1 < args.Length:
                    if (int.TryParse(args[++i], out var pp)) parentPid = pp;
                    break;
                case "--no-p2p":
                    noP2p = true;
                    break;
                case "--wfd-ie":
                    useWfdIe = true;
                    break;
            }
        }

        return await RunStartAsync(name, pin, rtspPort, rtpPort, tsUdp, noP2p, useWfdIe, parentPid);
    }

    private static (bool HasMiracastDriver, string DriverName) ProbeWlanDriver()
    {
        try
        {
            var psi = new ProcessStartInfo("netsh", "wlan show drivers")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            using var proc = Process.Start(psi);
            if (proc == null) return (false, "");
            var output = proc.StandardOutput.ReadToEnd();
            proc.WaitForExit(3000);
            string driver = "";
            foreach (var rawLine in output.Split('\n'))
            {
                var line = rawLine.Trim();
                if (line.StartsWith("Driver", StringComparison.OrdinalIgnoreCase))
                {
                    var idx = line.IndexOf(':');
                    if (idx > 0) driver = line[(idx + 1)..].Trim();
                }
            }
            bool supported = output.Contains("Yes", StringComparison.OrdinalIgnoreCase)
                || output.Contains(": Sim", StringComparison.OrdinalIgnoreCase);
            return (supported, driver);
        }
        catch
        {
            return (false, "");
        }
    }

    private static WiFiDirectInformationElement BuildWfdIe(int rtspPort)
    {
        // WFD IE Sub-element 0 (WFD Device Info):
        // bytes: [0x00 = DeviceInfo][0x00, 0x06 = len 6][devInfo BE 0x0011 = PrimarySink+Available][rtspPort BE][maxMbps=50 BE]
        byte hiPort = (byte)((rtspPort >> 8) & 0xFF);
        byte loPort = (byte)(rtspPort & 0xFF);
        byte[] payload = { 0x00, 0x00, 0x06, 0x00, 0x11, hiPort, loPort, 0x00, 0x32 };

        var ie = new WiFiDirectInformationElement
        {
            Oui = new byte[] { 0x50, 0x6F, 0x9A }.AsBuffer(),
            OuiType = 0x0A,
            Value = payload.AsBuffer(),
        };
        return ie;
    }

    private static string ProbeMiracastReceiverStatus()
    {
        try
        {
            var rx = new MiracastReceiver();
            var st = rx.GetStatus();
            return st.WiFiStatus.ToString();
        }
        catch (Exception ex)
        {
            return "Unavailable: " + ex.Message;
        }
    }

    private static bool ProbeWirelessDisplayInstalled()
    {
        try
        {
            var winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            var rxExe = Path.Combine(winDir, "SystemApps", "Microsoft.PPIProjection_cw5n1h2txyewy", "Receiver.exe");
            return File.Exists(rxExe);
        }
        catch
        {
            return false;
        }
    }

    private static bool CheckFirewallRuleExists(string ruleName)
    {
        try
        {
            var psi = new ProcessStartInfo("netsh", $"advfirewall firewall show rule name=\"{ruleName}\"")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            using var p = Process.Start(psi);
            if (p == null) return false;
            p.WaitForExit(2000);
            return p.ExitCode == 0;
        }
        catch
        {
            return false;
        }
    }

    private static bool ProbeFirewallReady()
    {
        return CheckFirewallRuleExists("CastDeck AirPlay")
            && CheckFirewallRuleExists("CastDeck Miracast");
    }

    private static async Task<(WiFiDirectAdvertisementPublisher? pub, bool ok, string err)> TryStartWfdPublisherAsync(
        int rtspPort, bool withWfdIe, int timeoutMs = 1500)
    {
        var publisher = new WiFiDirectAdvertisementPublisher();
        // Wi-Fi Direct P2P puro sem criar rede SoftAP/hotspot (mantém o PC na mesma rede Wi-Fi)
        publisher.Advertisement.IsAutonomousGroupOwnerEnabled = false;
        publisher.Advertisement.ListenStateDiscoverability = WiFiDirectAdvertisementListenStateDiscoverability.Normal;
        publisher.Advertisement.LegacySettings.IsEnabled = false;
        if (withWfdIe)
        {
            publisher.Advertisement.InformationElements.Add(BuildWfdIe(rtspPort));
        }

        var tcs = new TaskCompletionSource<(bool ok, string err)>(TaskCreationOptions.RunContinuationsAsynchronously);
        publisher.StatusChanged += (_, e) =>
        {
            if (e.Status == WiFiDirectAdvertisementPublisherStatus.Started)
                tcs.TrySetResult((true, ""));
            else if (e.Status == WiFiDirectAdvertisementPublisherStatus.Aborted)
                tcs.TrySetResult((false, $"WiFiDirect Aborted: {e.Error}"));
        };

        publisher.Start();
        var done = await Task.WhenAny(tcs.Task, Task.Delay(timeoutMs));
        if (done == tcs.Task)
        {
            var res = await tcs.Task;
            if (!res.ok)
            {
                try { publisher.Stop(); } catch { }
                return (null, false, res.err);
            }
            return (publisher, true, "");
        }
        try { publisher.Stop(); } catch { }
        return (null, false, "Timeout iniciando WiFiDirectAdvertisementPublisher.");
    }

    private static Task<int> RunCheckAsync()
    {
        var (drvOk, driverName) = ProbeWlanDriver();
        var rxStatus = ProbeMiracastReceiverStatus();
        bool rxSupported = rxStatus.Equals("MiracastSupported", StringComparison.OrdinalIgnoreCase);
        bool ok = drvOk || rxSupported;
        bool wfdDisplayInstalled = ProbeWirelessDisplayInstalled();
        bool firewallReady = ProbeFirewallReady();

        EmitJson(new
        {
            supported = ok,
            wifiDirect = ok,
            wfdIe = false,
            wirelessDisplayInstalled = wfdDisplayInstalled,
            firewallReady,
            ready = ok && wfdDisplayInstalled && firewallReady,
            driverSupported = drvOk,
            driver = driverName,
            miracastStatus = rxStatus,
            method = "wfd-rtsp",
            reason = "",
        });
        return Task.FromResult(0);
    }

    private static async Task<int> RunStartAsync(
        string name, string pin, int rtspPort, int rtpPort, string tsUdpStr, bool noP2p, bool useWfdIe, int parentPid)
    {
        var cts = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };
        _ = Task.Run(() =>
        {
            try
            {
                string? line;
                while ((line = Console.ReadLine()) != null)
                {
                    if (line.Trim().Equals("quit", StringComparison.OrdinalIgnoreCase))
                    {
                        cts.Cancel();
                        break;
                    }
                }
                cts.Cancel();
            }
            catch
            {
                cts.Cancel();
            }
        });

        if (parentPid > 0)
        {
            _ = Task.Run(async () =>
            {
                try
                {
                    using var p = Process.GetProcessById(parentPid);
                    await p.WaitForExitAsync(cts.Token);
                }
                catch { }
                cts.Cancel();
            });
        }

        var udpTargetParts = tsUdpStr.Split(':');
        var udpHost = IPAddress.Parse(udpTargetParts[0]);
        var udpPort = udpTargetParts.Length > 1 && int.TryParse(udpTargetParts[1], out var p) ? p : 42000;
        var tsEndPoint = new IPEndPoint(udpHost, udpPort);

        WiFiDirectAdvertisementPublisher? publisher = null;
        WiFiDirectConnectionListener? listener = null;
        var activeWfdDevices = new List<WiFiDirectDevice>();

        if (!noP2p)
        {
            try
            {
                listener = new WiFiDirectConnectionListener();
                listener.ConnectionRequested += async (_, args) =>
                {
                    var req = args.GetConnectionRequest();
                    var devName = req.DeviceInformation?.Name ?? "Android";
                    try
                    {
                        var connParams = new WiFiDirectConnectionParameters();
                        connParams.GroupOwnerIntent = 15;
                        var dev = await WiFiDirectDevice.FromIdAsync(req.DeviceInformation!.Id, connParams);
                        lock (activeWfdDevices) activeWfdDevices.Add(dev);
                        var eps = dev.GetConnectionEndpointPairs();
                        var remoteIp = eps.Count > 0 ? eps[0].RemoteHostName?.CanonicalName : "";
                        var localIp = eps.Count > 0 ? eps[0].LocalHostName?.CanonicalName : "";
                        EmitJson(new { @event = "p2p_connected", device = devName, remoteIp, localIp });
                    }
                    catch (Exception ex)
                    {
                        EmitJson(new { @event = "p2p_error", device = devName, message = ex.Message });
                    }
                };

                var (pub, ok, err) = await TryStartWfdPublisherAsync(rtspPort, useWfdIe, 1500);
                if (ok && pub != null)
                {
                    publisher = pub;
                    EmitJson(new { @event = "p2p_started", mode = "p2p-no-ap", wfdIe = useWfdIe });
                }
                else
                {
                    EmitJson(new { @event = "p2p_error", message = err });
                }
            }
            catch (Exception ex)
            {
                EmitJson(new { @event = "p2p_error", message = ex.Message });
            }
        }

        using var rtpClient = new UdpClient(new IPEndPoint(IPAddress.Any, rtpPort));
        using var tsSender = new UdpClient();
        var rtpTask = RunRtpToTsLoopAsync(rtpClient, tsSender, tsEndPoint, cts.Token);

        var tcp = new TcpListener(IPAddress.Any, rtspPort);
        using var cancelReg = cts.Token.Register(() =>
        {
            try { tcp.Stop(); } catch { }
            try { rtpClient.Close(); } catch { }
            try { publisher?.Stop(); } catch { }
        });

        try
        {
            tcp.Start();
            EmitJson(new { @event = "listening", name, rtspPort, rtpPort, tsUdp = tsUdpStr });
            while (!cts.IsCancellationRequested)
            {
                var client = await tcp.AcceptTcpClientAsync(cts.Token);
                _ = HandleRtspClientAsync(client, rtpPort, cts.Token);
            }
        }
        catch (OperationCanceledException) { }
        catch (SocketException) when (cts.IsCancellationRequested) { }
        catch (ObjectDisposedException) when (cts.IsCancellationRequested) { }
        catch (Exception ex)
        {
            EmitJson(new { @event = "error", message = ex.Message });
        }
        finally
        {
            cts.Cancel();
            try { tcp.Stop(); } catch { }
            try { rtpClient.Close(); } catch { }
            try { publisher?.Stop(); } catch { }
            lock (activeWfdDevices)
            {
                foreach (var d in activeWfdDevices)
                {
                    try { d.Dispose(); } catch { }
                }
            }
            try { await rtpTask.ConfigureAwait(false); } catch { }
        }

        EmitJson(new { @event = "stopped" });
        return 0;
    }

    private static string SanitizeSsid(string raw)
    {
        var sb = new StringBuilder();
        foreach (char ch in raw)
        {
            if (char.IsLetterOrDigit(ch) || ch == '-' || ch == '_') sb.Append(ch);
            else if (ch == ' ') sb.Append('-');
            if (sb.Length >= 20) break;
        }
        return sb.Length > 0 ? sb.ToString() : "CastDeck";
    }

    private static async Task RunRtpToTsLoopAsync(UdpClient rtpClient, UdpClient tsSender, IPEndPoint tsTarget, CancellationToken ct)
    {
        bool sentFirst = false;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var res = await rtpClient.ReceiveAsync(ct);
                var buf = res.Buffer;
                if (buf.Length == 0) continue;

                ReadOnlyMemory<byte> payload;
                if (buf[0] == 0x47)
                {
                    // MPEG-TS puro sem wrapper RTP
                    payload = buf;
                }
                else if (buf.Length >= 12 && (buf[0] >> 6) == 2)
                {
                    // Cabeçalho RTP padrão (12B + CSRC*4 + possível extensão RFC 3550)
                    int csrcCount = buf[0] & 0x0F;
                    bool hasExt = (buf[0] & 0x10) != 0;
                    int offset = 12 + csrcCount * 4;
                    if (hasExt && buf.Length >= offset + 4)
                    {
                        int extWords = (buf[offset + 2] << 8) | buf[offset + 3];
                        offset += 4 + extWords * 4;
                    }
                    if (offset >= buf.Length) continue;
                    payload = buf.AsMemory(offset);
                }
                else
                {
                    continue;
                }

                if (!sentFirst)
                {
                    sentFirst = true;
                    EmitJson(new { @event = "streaming", bytes = payload.Length });
                }
                await tsSender.SendAsync(payload, tsTarget, ct);
            }
            catch (OperationCanceledException) { break; }
            catch { }
        }
    }

    private static async Task HandleRtspClientAsync(TcpClient client, int rtpPort, CancellationToken ct)
    {
        using (client)
        {
            try
            {
                var stream = client.GetStream();
                var remote = client.Client.RemoteEndPoint?.ToString() ?? "";
                EmitJson(new { @event = "rtsp_connected", remote });

                int cseq = 1;
                // Passo M1 iniciado pelo Sink (padrão WFD 1.0): pergunta opções ao Source (Android)
                await SendRtspRequestAsync(stream, "OPTIONS", "*", ++cseq,
                    "Require: org.wfa.wfd1.0\r\n");

                var buf = new byte[16384];
                var pending = new List<byte>();
                bool m3Sent = false;
                bool m4Sent = false;

                using var keepaliveCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                _ = Task.Run(async () =>
                {
                    while (!keepaliveCts.IsCancellationRequested)
                    {
                        try { await Task.Delay(12000, keepaliveCts.Token).ConfigureAwait(false); }
                        catch { break; }
                        try
                        {
                            await SendRtspRequestAsync(stream, "GET_PARAMETER", "rtsp://localhost/wfd1.0", Interlocked.Increment(ref cseq), "");
                        }
                        catch { break; }
                    }
                }, keepaliveCts.Token);

                while (!ct.IsCancellationRequested)
                {
                    int n;
                    try { n = await stream.ReadAsync(buf, 0, buf.Length, ct); }
                    catch { break; }
                    if (n <= 0) break;
                    for (int k = 0; k < n; k++) pending.Add(buf[k]);

                    while (TryExtractRtspMessage(pending, out var msg))
                    {
                        if (msg.StartsWith("RTSP/1.0", StringComparison.OrdinalIgnoreCase))
                        {
                            // Resposta do Android ao nosso M1 / M3 / M4 / M16
                            if (!m3Sent && msg.Contains("200 OK", StringComparison.OrdinalIgnoreCase))
                            {
                                m3Sent = true;
                                var bodyM3 = "wfd_video_formats\r\nwfd_audio_codecs\r\nwfd_client_rtp_ports\r\nwfd_content_protection\r\n";
                                await SendRtspRequestAsync(stream, "GET_PARAMETER", "rtsp://localhost/wfd1.0", Interlocked.Increment(ref cseq),
                                    "Content-Type: text/parameters\r\n", bodyM3);
                            }
                            else if (m3Sent && !m4Sent && msg.Contains("wfd_video_formats", StringComparison.OrdinalIgnoreCase))
                            {
                                m4Sent = true;
                                var bodyM4 =
                                    "wfd_video_formats: 00 00 02 04 0001FFFF 3FFFFFFF 00000FFF 00 0000 0000 00 none none\r\n" +
                                    "wfd_audio_codecs: LPCM 00000003 00, AAC 0000000F 00\r\n" +
                                    $"wfd_client_rtp_ports: RTP/AVP/UDP;unicast {rtpPort} 0 mode=play\r\n" +
                                    "wfd_presentation_URL: rtsp://localhost/wfd1.0/streamid=0 none\r\n" +
                                    "wfd_trigger_method: SETUP\r\n";
                                await SendRtspRequestAsync(stream, "SET_PARAMETER", "rtsp://localhost/wfd1.0", Interlocked.Increment(ref cseq),
                                    "Content-Type: text/parameters\r\n", bodyM4);
                            }
                            continue;
                        }

                        // Requisição do Source Android (M2 OPTIONS, M5/M6 SETUP, M7 PLAY, M8 TEARDOWN)
                        var firstLineEnd = msg.IndexOf("\r\n", StringComparison.Ordinal);
                        var firstLine = firstLineEnd > 0 ? msg[..firstLineEnd] : msg;
                        var reqCseq = ExtractHeader(msg, "CSeq") ?? "1";

                        if (firstLine.StartsWith("OPTIONS ", StringComparison.OrdinalIgnoreCase))
                        {
                            await SendRtspResponseAsync(stream, reqCseq,
                                "Public: org.wfa.wfd1.0, GET_PARAMETER, SET_PARAMETER, SETUP, PLAY, TEARDOWN, PAUSE\r\n");
                            if (!m3Sent)
                            {
                                m3Sent = true;
                                var bodyM3 = "wfd_video_formats\r\nwfd_audio_codecs\r\nwfd_client_rtp_ports\r\nwfd_content_protection\r\n";
                                await SendRtspRequestAsync(stream, "GET_PARAMETER", "rtsp://localhost/wfd1.0", Interlocked.Increment(ref cseq),
                                    "Content-Type: text/parameters\r\n", bodyM3);
                            }
                        }
                        else if (firstLine.StartsWith("GET_PARAMETER ", StringComparison.OrdinalIgnoreCase))
                        {
                            var reply = $"wfd_client_rtp_ports: RTP/AVP/UDP;unicast {rtpPort} 0 mode=play\r\n";
                            await SendRtspResponseAsync(stream, reqCseq, "Content-Type: text/parameters\r\n", reply);
                        }
                        else if (firstLine.StartsWith("SET_PARAMETER ", StringComparison.OrdinalIgnoreCase))
                        {
                            await SendRtspResponseAsync(stream, reqCseq, "");
                        }
                        else if (firstLine.StartsWith("SETUP ", StringComparison.OrdinalIgnoreCase))
                        {
                            await SendRtspResponseAsync(stream, reqCseq,
                                $"Session: 12345678\r\nTransport: RTP/AVP/UDP;unicast;client_port={rtpPort}-{rtpPort + 1};server_port=19010-19011\r\n");
                            EmitJson(new { @event = "rtsp_setup", rtpPort });
                        }
                        else if (firstLine.StartsWith("PLAY ", StringComparison.OrdinalIgnoreCase))
                        {
                            await SendRtspResponseAsync(stream, reqCseq, "Session: 12345678\r\n");
                            EmitJson(new { @event = "rtsp_playing", rtpPort });
                        }
                        else if (firstLine.StartsWith("PAUSE ", StringComparison.OrdinalIgnoreCase))
                        {
                            await SendRtspResponseAsync(stream, reqCseq, "Session: 12345678\r\n");
                        }
                        else if (firstLine.StartsWith("TEARDOWN ", StringComparison.OrdinalIgnoreCase))
                        {
                            await SendRtspResponseAsync(stream, reqCseq, "Session: 12345678\r\n");
                            EmitJson(new { @event = "rtsp_teardown" });
                            keepaliveCts.Cancel();
                            return;
                        }
                        else
                        {
                            await SendRtspResponseAsync(stream, reqCseq, "");
                        }
                    }
                }
                keepaliveCts.Cancel();
            }
            catch { }
        }
    }

    private static bool TryExtractRtspMessage(List<byte> pending, out string message)
    {
        message = "";
        var text = Encoding.ASCII.GetString(pending.ToArray());
        var hdrEnd = text.IndexOf("\r\n\r\n", StringComparison.Ordinal);
        if (hdrEnd < 0) return false;
        int len = 0;
        var cl = ExtractHeader(text[..hdrEnd], "Content-Length");
        if (!string.IsNullOrEmpty(cl) && int.TryParse(cl.Trim(), out var parsed)) len = parsed;
        int total = hdrEnd + 4 + len;
        if (pending.Count < total) return false;
        message = Encoding.UTF8.GetString(pending.GetRange(0, total).ToArray());
        pending.RemoveRange(0, total);
        return true;
    }

    private static string? ExtractHeader(string msg, string name)
    {
        var m = Regex.Match(msg, $@"^{Regex.Escape(name)}:\s*(.+?)\r?$", RegexOptions.Multiline | RegexOptions.IgnoreCase);
        return m.Success ? m.Groups[1].Value.Trim() : null;
    }

    private static async Task SendRtspRequestAsync(NetworkStream stream, string method, string uri, int cseq, string extraHeaders, string body = "")
    {
        var bodyBytes = Encoding.UTF8.GetBytes(body);
        var clHeader = bodyBytes.Length > 0 ? $"Content-Length: {bodyBytes.Length}\r\n" : "";
        var raw = $"{method} {uri} RTSP/1.0\r\nCSeq: {cseq}\r\n{extraHeaders}{clHeader}\r\n{body}";
        var bytes = Encoding.UTF8.GetBytes(raw);
        await stream.WriteAsync(bytes, 0, bytes.Length);
        await stream.FlushAsync();
    }

    private static async Task SendRtspResponseAsync(NetworkStream stream, string cseq, string extraHeaders, string body = "")
    {
        var bodyBytes = Encoding.UTF8.GetBytes(body);
        var clHeader = bodyBytes.Length > 0 ? $"Content-Length: {bodyBytes.Length}\r\n" : "";
        var raw = $"RTSP/1.0 200 OK\r\nCSeq: {cseq}\r\n{extraHeaders}{clHeader}\r\n{body}";
        var bytes = Encoding.UTF8.GetBytes(raw);
        await stream.WriteAsync(bytes, 0, bytes.Length);
        await stream.FlushAsync();
    }
}
