// CastDeck DeckLink probe: read-only status through the Blackmagic COM/SDK.
// Does not open DirectShow, does not enable video input, and does not touch the signal.
// Output: one JSON line with every DeckLink device and its status flags.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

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

[ComVisible(true)]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkInputCallbackManaged
{
    [PreserveSig] int VideoInputFormatChanged(uint events, IntPtr mode, uint formatFlags);
    [PreserveSig] int VideoInputFrameArrived(IntPtr videoFrame, IntPtr audioPacket);
}

[ComVisible(true)]
public sealed class DeckLinkFrameWatcher : IDeckLinkInputCallbackManaged
{
    public int Frames;
    public int NonBlack;
    public int FormatChanges;
    public int VideoInputFormatChanged(uint events, IntPtr mode, uint formatFlags)
    {
        System.Threading.Interlocked.Increment(ref FormatChanges);
        return 0;
    }
    public int VideoInputFrameArrived(IntPtr videoFrame, IntPtr audioPacket)
    {
        System.Threading.Interlocked.Increment(ref Frames);
        if (Frames > 8 || videoFrame == IntPtr.Zero) return 0;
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
            if (w <= 0 || h <= 0 || rb <= 0) return 0;
            if (frame.GetBytes(out buf) != 0 || buf == IntPtr.Zero) return 0;
            int total = Math.Min(rb * h, 1920 * 1080 * 2);
            int min = 255, max = 0;
            int step = Math.Max(4, total / 4096) & ~3;
            for (int i = 1; i < total; i += step)
            {
                int y = Marshal.ReadByte(buf, i);
                if (y < min) min = y;
                if (y > max) max = y;
            }
            if (max > 40 || max - min > 20) System.Threading.Interlocked.Increment(ref NonBlack);
        }
        catch { }
        finally
        {
            if (obj != null) Marshal.ReleaseComObject(obj);
        }
        return 0;
    }
}

[ComImport, Guid("5F558200-4028-49BC-BEAC-DB3FA4A96E46"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDeckLinkStatus
{
    [PreserveSig] int GetFlag(uint statusID, out int value);
    [PreserveSig] int GetInt(uint statusID, out long value);
    [PreserveSig] int GetString(uint statusID, [MarshalAs(UnmanagedType.BStr)] out string value);
    [PreserveSig] int GetBytes(uint statusID, IntPtr buffer, ref uint bufferSize);
}

public static class DeckLinkProbe
{
    static uint FourCC(string s)
    {
        return ((uint)s[0] << 24) | ((uint)s[1] << 16) | ((uint)s[2] << 8) | (uint)s[3];
    }

    static string Hex(long v)
    {
        return "0x" + v.ToString("X8");
    }

    static string Json(string s)
    {
        if (s == null) return "null";
        var b = new StringBuilder("\"");
        foreach (char c in s)
        {
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < ' ') b.Append("\\u").Append(((int)c).ToString("X4"));
            else b.Append(c);
        }
        return b.Append('"').ToString();
    }

    static void DetectFrames(IDeckLink dl, out int frames, out int nonBlack, out int formatChanges, out long detectedDvim, out long detectedCvim, out string err)
    {
        frames = 0; nonBlack = 0; formatChanges = 0; detectedDvim = 0; detectedCvim = 0; err = null;
        IntPtr callbackPtr = IntPtr.Zero;
        var watcher = new DeckLinkFrameWatcher();
        try
        {
            var input = dl as IDeckLinkInput;
            if (input == null) { err = "IDeckLinkInput indisponivel"; return; }
            callbackPtr = Marshal.GetComInterfaceForObject(watcher, typeof(IDeckLinkInputCallbackManaged));
            int hr = input.SetCallback(callbackPtr);
            if (hr != 0) { err = "SetCallback 0x" + hr.ToString("X8"); return; }
            hr = input.EnableVideoInput(FourCC("Hp30"), FourCC("2vuy"), 1);
            if (hr != 0) { err = "EnableVideoInput 0x" + hr.ToString("X8"); return; }
            bool started = false;
            try
            {
                hr = input.StartStreams();
                if (hr != 0) { err = "StartStreams 0x" + hr.ToString("X8"); return; }
                started = true;
                System.Threading.Thread.Sleep(1000);
                try
                {
                    var st = dl as IDeckLinkStatus;
                    if (st != null)
                    {
                        st.GetInt(FourCC("dvim"), out detectedDvim);
                        st.GetInt(FourCC("cvim"), out detectedCvim);
                    }
                }
                catch {}
            }
            finally
            {
                if (started) input.StopStreams();
                input.DisableVideoInput();
                input.SetCallback(IntPtr.Zero);
            }
            frames = watcher.Frames;
            nonBlack = watcher.NonBlack;
            formatChanges = watcher.FormatChanges;
        }
        catch (Exception e) { err = e.Message; }
        finally
        {
            if (callbackPtr != IntPtr.Zero) Marshal.Release(callbackPtr);
        }
    }

    public static int Main(string[] args)
    {
        bool json = Array.IndexOf(args, "--json") >= 0;
        bool detectFrames = Array.IndexOf(args, "--detect-frames") >= 0;
        try
        {
            var it = (IDeckLinkIterator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BA6C6F44-6DA5-4DCE-94AA-EE2D1372A676")));
            var devices = new List<string>();
            IDeckLink dl;
            int i = 0;
            while (it.Next(out dl) == 0 && dl != null)
            {
                string model = null, display = null;
                try { dl.GetModelName(out model); } catch {}
                try { dl.GetDisplayName(out display); } catch {}
                long dvim = 0, cvim = 0, busy = 0;
                int visl = 0;
                string err = null;
                int frames = 0, nonBlack = 0, formatChanges = 0;
                long detectedDvim = 0, detectedCvim = 0;
                string detectError = null;
                if (detectFrames) DetectFrames(dl, out frames, out nonBlack, out formatChanges, out detectedDvim, out detectedCvim, out detectError);
                try
                {
                    var st = dl as IDeckLinkStatus;
                    if (st == null) throw new InvalidCastException("IDeckLinkStatus indisponivel");
                    if (st.GetInt(FourCC("dvim"), out dvim) != 0) dvim = 0;
                    if (st.GetInt(FourCC("cvim"), out cvim) != 0) cvim = 0;
                    if (st.GetInt(FourCC("busy"), out busy) != 0) busy = 0;
                    if (st.GetFlag(FourCC("visl"), out visl) != 0) visl = 0;
                }
                catch (Exception e) { err = e.Message; }

                if (json)
                {
                    devices.Add(
                        "{" +
                        "\"index\":" + i + "," +
                        "\"model\":" + Json(model) + "," +
                        "\"display\":" + Json(display) + "," +
                        "\"dvim\":" + dvim + "," +
                        "\"cvim\":" + cvim + "," +
                        "\"busy\":" + busy + "," +
                        "\"visl\":" + (visl != 0 ? "true" : "false") + "," +
                        "\"frames\":" + frames + "," +
                        "\"nonBlack\":" + nonBlack + "," +
                        "\"formatChanges\":" + formatChanges + "," +
                        "\"detectedDvim\":" + detectedDvim + "," +
                        "\"detectedCvim\":" + detectedCvim + "," +
                        "\"detectError\":" + Json(detectError) + "," +
                        "\"error\":" + Json(err) +
                        "}"
                    );
                }
                else
                {
                    Console.WriteLine("Device #" + i + ": " + display + " (" + model + ")");
                    Console.WriteLine("  DetectedVideoInputMode: " + Hex(dvim));
                    Console.WriteLine("  CurrentVideoInputMode:  " + Hex(cvim));
                    Console.WriteLine("  BusyFlags:              " + Hex(busy));
                    Console.WriteLine("  VideoInputSignalLocked: " + (visl != 0));
                    if (err != null) Console.WriteLine("  Error: " + err);
                }
                i++;
            }
            if (json) Console.WriteLine("{\"devices\":[" + string.Join(",", devices) + "]}");
            return 0;
        }
        catch (Exception e)
        {
            if (json) Console.WriteLine("{\"error\":" + Json(e.Message) + "}");
            else Console.Error.WriteLine(e.Message);
            return 1;
        }
    }
}
