// CastDeck DeckLink capture: IDeckLinkInput -> JPEG frames on stdout (no DirectShow).
// Uso: castdeck-decklink-capture.exe --device-index 1
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Concurrent;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("50FB36CD-3063-4B73-BDBB-958087F2D8BA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkIterator
{
    [PreserveSig] int Next([MarshalAs(UnmanagedType.Interface)] out IDeckLink deckLinkInstance);
}

[ComImport, Guid("C418FBDD-0587-48ED-8FE5-640F0A14AF91"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLink
{
    [PreserveSig] int GetModelName([MarshalAs(UnmanagedType.BStr)] out string modelName);
    [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.BStr)] out string displayName);
}

[ComImport, Guid("AF22762B-DFAC-4846-AA79-FA8883560995"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkInput
{
    [PreserveSig] int DoesSupportVideoMode(uint displayMode, uint pixelFormat, uint flags, out uint result, out IntPtr resultDisplayMode);
    [PreserveSig] int GetDisplayModeIterator(out IntPtr iterator);
    [PreserveSig] int SetScreenPreviewCallback(IntPtr previewCallback);
    [PreserveSig] int EnableVideoInput(uint displayMode, uint pixelFormat, uint flags);
    [PreserveSig] int DisableVideoInput();
    [PreserveSig] int GetAvailableVideoFrameCount(out uint availableFrameCount);
    [PreserveSig] int SetVideoInputFrameMemoryAllocator(IntPtr allocator);
    [PreserveSig] int EnableAudioInput(uint sampleRate, uint sampleType, uint channelCount);
    [PreserveSig] int DisableAudioInput();
    [PreserveSig] int GetAvailableAudioSampleFrameCount(out uint availableSampleFrameCount);
    [PreserveSig] int StartStreams();
    [PreserveSig] int StopStreams();
    [PreserveSig] int PauseStreams();
    [PreserveSig] int FlushStreams();
    [PreserveSig] int SetCallback(IntPtr callback);
}

[ComImport, Guid("3F716FE0-F023-4111-BE5D-EF4414C05B17"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkVideoFrame
{
    [PreserveSig] int GetWidth();
    [PreserveSig] int GetHeight();
    [PreserveSig] int GetRowBytes();
    [PreserveSig] uint GetPixelFormat();
    [PreserveSig] uint GetFlags();
    [PreserveSig] int GetBytes(out IntPtr buffer);
}

[ComImport, Guid("E43D5870-2894-11DE-8C30-0800200C9A66"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkAudioInputPacket
{
    [PreserveSig] int GetSampleFrameCount();
    [PreserveSig] int GetBytes(out IntPtr buffer);
    [PreserveSig] int GetPacketTime(out long packetTime, uint timeScale);
}

[ComVisible(true)]
[Guid("D1C4A1B2-9E7F-4C2A-8F6A-3B1D2E4F5A6B")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkInputCallbackManaged
{
    [PreserveSig] int VideoInputFormatChanged(uint events, IntPtr mode, uint formatFlags);
    [PreserveSig] int VideoInputFrameArrived(IntPtr videoFrame, IntPtr audioPacket);
}

public sealed class VideoFrameData
{
    public byte[] Src;
    public int W, H, Rb;
}

public sealed class CaptureWriter : IDeckLinkInputCallbackManaged
{
    readonly Stream stdout;
    readonly ImageCodecInfo jpeg;
    readonly EncoderParameters jpegParams;
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly ConcurrentQueue<byte[]> audioQueue = new ConcurrentQueue<byte[]>();
    readonly ConcurrentQueue<VideoFrameData> videoQueue = new ConcurrentQueue<VideoFrameData>();
    TcpListener audioListener;
    NetworkStream audioStream;
    int audioPort;
    long lastWriteMs;
    public int Frames;
    public int NonBlack;
    public int AudioPackets;
    public int Width;
    public int Height;

    public CaptureWriter()
    {
        stdout = Console.OpenStandardOutput();
        jpeg = FindJpegEncoder();
        jpegParams = new EncoderParameters(1);
        jpegParams.Param[0] = new EncoderParameter(Encoder.Quality, 72L);
        StartAudioServer();
        StartVideoWorker();
    }

    void StartVideoWorker()
    {
        var worker = new Thread(() =>
        {
            while (true)
            {
                VideoFrameData vf;
                if (videoQueue.TryDequeue(out vf)) EncodeFrame(vf);
                else Thread.Sleep(1);
            }
        });
        worker.IsBackground = true;
        worker.Start();
    }

    void StartAudioServer()
    {
        try
        {
            audioListener = new TcpListener(IPAddress.Loopback, 0);
            audioListener.Start();
            audioPort = ((IPEndPoint)audioListener.LocalEndpoint).Port;
            Console.Error.WriteLine("[capture] audio-port " + audioPort);
            var accept = new Thread(() =>
            {
                try { audioStream = audioListener.AcceptTcpClient().GetStream(); } catch {}
            });
            accept.IsBackground = true;
            accept.Start();
            var sender = new Thread(() =>
            {
                while (true)
                {
                    byte[] pcm;
                    if (audioQueue.TryDequeue(out pcm) && audioStream != null)
                    {
                        try
                        {
                            var len = BitConverter.GetBytes(pcm.Length);
                            audioStream.Write(len, 0, 4);
                            audioStream.Write(pcm, 0, pcm.Length);
                            audioStream.Flush();
                        }
                        catch { audioStream = null; }
                    }
                    else Thread.Sleep(3);
                }
            });
            sender.IsBackground = true;
            sender.Start();
        }
        catch (Exception e) { Console.Error.WriteLine("[capture] audio server: " + e.Message); }
    }

    static ImageCodecInfo FindJpegEncoder()
    {
        foreach (var c in ImageCodecInfo.GetImageEncoders())
            if (c.MimeType == "image/jpeg") return c;
        throw new InvalidOperationException("encoder JPEG indisponivel");
    }

    static int Clamp(int v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

    public int VideoInputFormatChanged(uint events, IntPtr mode, uint formatFlags)
    {
        return 0;
    }

    public int VideoInputFrameArrived(IntPtr videoFrame, IntPtr audioPacket)
    {
        if (audioPacket != IntPtr.Zero)
        {
            Interlocked.Increment(ref AudioPackets);
            object aobj = null;
            try
            {
                aobj = Marshal.GetObjectForIUnknown(audioPacket);
                var ap = aobj as IDeckLinkAudioInputPacket;
                if (ap != null)
                {
                    int frames = ap.GetSampleFrameCount();
                    IntPtr abuf;
                    if (frames > 0 && ap.GetBytes(out abuf) == 0 && abuf != IntPtr.Zero)
                    {
                        int n = frames * 4; // 2 canais * 16-bit
                        var pcm = new byte[n];
                        Marshal.Copy(abuf, pcm, 0, n);
                        audioQueue.Enqueue(pcm);
                    }
                }
            }
            catch { }
            finally { if (aobj != null) Marshal.ReleaseComObject(aobj); }
        }
        if (videoFrame == IntPtr.Zero) return 0;
        if (videoQueue.Count > 3) return 0;

        object obj = null;
        try
        {
            obj = Marshal.GetObjectForIUnknown(videoFrame);
            var frame = obj as IDeckLinkVideoFrame;
            if (frame == null) return 0;
            int w = frame.GetWidth();
            int h = frame.GetHeight();
            int rb = frame.GetRowBytes();
            uint pf = frame.GetPixelFormat();
            uint fl = frame.GetFlags();
            IntPtr buf;
            if (w <= 0 || h <= 0 || rb <= 0 || frame.GetBytes(out buf) != 0 || buf == IntPtr.Zero) return 0;
            int srcSize = rb * h;
            var src = new byte[srcSize];
            Marshal.Copy(buf, src, 0, srcSize);
            videoQueue.Enqueue(new VideoFrameData { Src = src, W = w, H = h, Rb = rb });
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("[capture] frame: " + e.Message);
        }
        finally
        {
            if (obj != null) Marshal.ReleaseComObject(obj);
        }
        return 0;
    }

    void EncodeFrame(VideoFrameData vf)
    {
        try
        {
            byte[] src = vf.Src;
            int w = vf.W, h = vf.H, rb = vf.Rb;
            byte[] rgb = new byte[w * h * 3];
            int min = 255, max = 0;
            for (int y = 0; y < h; y++)
            {
                int si = y * rb;
                int di = y * w * 3;
                for (int x = 0; x < w; x += 2)
                {
                    int u = src[si] - 128;
                    int y0 = src[si + 1];
                    int v = src[si + 2] - 128;
                    int y1 = src[si + 3];
                    si += 4;
                    int c0 = y0 - 16;
                    int c1 = y1 - 16;
                    int r0 = (298 * c0 + 409 * v + 128) >> 8;
                    int g0 = (298 * c0 - 100 * u - 208 * v + 128) >> 8;
                    int b0 = (298 * c0 + 516 * u + 128) >> 8;
                    int r1 = (298 * c1 + 409 * v + 128) >> 8;
                    int g1 = (298 * c1 - 100 * u - 208 * v + 128) >> 8;
                    int b1 = (298 * c1 + 516 * u + 128) >> 8;
                    rgb[di] = (byte)Clamp(b0); rgb[di + 1] = (byte)Clamp(g0); rgb[di + 2] = (byte)Clamp(r0); di += 3;
                    if (x + 1 < w) { rgb[di] = (byte)Clamp(b1); rgb[di + 1] = (byte)Clamp(g1); rgb[di + 2] = (byte)Clamp(r1); di += 3; }
                    if (y0 > max) max = y0;
                    if (y1 > max) max = y1;
                    if (y0 < min) min = y0;
                    if (y1 < min) min = y1;
                }
            }
            if (max > 40 || max - min > 20) Interlocked.Increment(ref NonBlack);
            Width = w;
            Height = h;
            using (var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb))
            {
                var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
                try { Marshal.Copy(rgb, 0, data.Scan0, rgb.Length); }
                finally { bmp.UnlockBits(data); }
                using (var ms = new MemoryStream())
                {
                    bmp.Save(ms, jpeg, jpegParams);
                    var bytes = ms.ToArray();
                    stdout.Write(bytes, 0, bytes.Length);
                    stdout.Flush();
                }
            }
            Interlocked.Increment(ref Frames);
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("[capture] encode: " + e.Message);
        }
    }
}

public static class DeckLinkCapture
{
    static uint FourCC(string s)
    {
        return ((uint)s[0] << 24) | ((uint)s[1] << 16) | ((uint)s[2] << 8) | (uint)s[3];
    }

    static int ParseIndex(string[] args)
    {
        for (int i = 0; i < args.Length - 1; i++)
            if (args[i] == "--device-index") return Math.Max(0, int.Parse(args[i + 1]));
        return 0;
    }

    public static int Main(string[] args)
    {
        bool capture = Array.IndexOf(args, "--capture") >= 0;
        int index = ParseIndex(args);
        uint mode = FourCC("Hp30");
        for (int m = 0; m < args.Length - 1; m++)
            if (args[m] == "--mode" && args[m + 1] == "hi59") mode = FourCC("Hi59");
        IntPtr callbackPtr = IntPtr.Zero;
        IDeckLinkInput input = null;
        var writer = new CaptureWriter();
        try
        {
            var it = (IDeckLinkIterator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BA6C6F44-6DA5-4DCE-94AA-EE2D1372A676")));
            IDeckLink selected = null;
            IDeckLink dl;
            int i = 0;
            while (it.Next(out dl) == 0 && dl != null)
            {
                if (i == index) selected = dl;
                i++;
            }
            if (selected == null)
            {
                Console.Error.WriteLine("[capture] dispositivo " + index + " nao encontrado");
                return 2;
            }
            string display = null;
            try { selected.GetDisplayName(out display); } catch {}
            Console.Error.WriteLine("[capture] device " + index + ": " + display);

            input = selected as IDeckLinkInput;
            if (input == null)
            {
                Console.Error.WriteLine("[capture] IDeckLinkInput indisponivel");
                return 3;
            }
            callbackPtr = Marshal.GetComInterfaceForObject(writer, typeof(IDeckLinkInputCallbackManaged));
            int hr = input.SetCallback(callbackPtr);
            if (hr != 0) { Console.Error.WriteLine("[capture] SetCallback 0x" + hr.ToString("X8")); return 4; }
            hr = input.EnableVideoInput(mode, FourCC("2vuy"), 1);
            if (hr != 0) { Console.Error.WriteLine("[capture] EnableVideoInput 0x" + hr.ToString("X8")); return 5; }
            int ahr = input.EnableAudioInput(48000, 16, 2);
            hr = input.StartStreams();
            if (hr != 0) { Console.Error.WriteLine("[capture] StartStreams 0x" + hr.ToString("X8")); return 6; }
            Console.Error.WriteLine("[capture] streaming");
            var parentWatch = new Thread(() =>
            {
                try
                {
                    var stdinStream = Console.OpenStandardInput();
                    while (stdinStream.ReadByte() >= 0) { }
                }
                catch {}
                Environment.Exit(0);
            });
            parentWatch.IsBackground = true;
            parentWatch.Start();
            Thread.Sleep(Timeout.Infinite);
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("[capture] " + e.Message);
            return 1;
        }
        finally
        {
            try { if (input != null) { input.StopStreams(); input.DisableVideoInput(); input.SetCallback(IntPtr.Zero); } } catch {}
            if (callbackPtr != IntPtr.Zero) Marshal.Release(callbackPtr);
        }
    }
}
