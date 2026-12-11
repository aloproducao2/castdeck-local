// SPDX-License-Identifier: AGPL-3.0-or-later
// Motor de captura nativa do receptor Windows Vídeo sem Fio (Microsoft.PPIProjection / Receiver.exe):
// Vídeo via Windows.Graphics.Capture + D3D11 (BGRA escalado com proporção) e áudio isolado por processo
// via WASAPI Process Loopback (VAD\Process_Loopback).

using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

namespace CastDeckMiracast;

internal static class WindowsCaptureEngine
{
    private const string ReceiverAumid = "shell:AppsFolder\\Microsoft.PPIProjection_cw5n1h2txyewy!Microsoft.PPIProjection";
    private const string VirtualAudioDeviceProcessLoopback = "VAD\\Process_Loopback";

    private static readonly Guid IidDirect3DDevice = new("A37624AB-8D5F-4650-9D3E-9EAE3D9BC670");
    private static readonly Guid IidDxgiDevice = new("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
    private static readonly Guid IidGraphicsCaptureItemInterop = new("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356");
    private static readonly Guid IidGraphicsCaptureItem = new("79C3F95B-31F7-4EC2-A464-632EF5D30760");
    private static readonly Guid IidDxgiInterfaceAccess = new("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1");
    private static readonly Guid IidD3d11Texture2D = new("6F15AAF2-D208-4E89-9AB4-489535D34F9C");
    private static readonly Guid IidAudioClient = new("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    private static readonly Guid IidAudioCaptureClient = new("C8ADBD64-E71E-48a0-A4DE-185C395CD317");

    private const uint D3d11CreateDeviceBgraSupport = 0x20;
    private const uint D3d11SdkVersion = 7;
    private const int D3dDriverTypeHardware = 1;
    private const int D3dDriverTypeWarp = 5;

    private const uint AudclntStreamFlagsLoopback = 0x00020000;
    private const uint AudclntStreamFlagsAutoConvertPcm = 0x80000000;
    private const uint AudclntStreamFlagsSrcDefaultQuality = 0x08000000;

    private static readonly IntPtr HwndBottom = new(1);
    private const uint SwpNosize = 0x0001;
    private const uint SwpNomove = 0x0002;
    private const uint SwpNoactivate = 0x0010;

    #region Native P/Invoke

    private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr hwndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    private static extern IntPtr SelectObject(IntPtr hdc, IntPtr h);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr ho);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFOHEADER pbmi, uint usage, out IntPtr ppvBits, IntPtr hSection, uint offset);

    [DllImport("d3d11.dll", CallingConvention = CallingConvention.StdCall)]
    private static extern unsafe int D3D11CreateDevice(
        IntPtr pAdapter,
        int driverType,
        IntPtr software,
        uint flags,
        uint* pFeatureLevels,
        uint featureLevels,
        uint sdkVersion,
        out IntPtr ppDevice,
        out uint pFeatureLevel,
        out IntPtr ppImmediateContext);

    [DllImport("d3d11.dll", CallingConvention = CallingConvention.StdCall)]
    private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr graphicsDevice);

    [DllImport("combase.dll", PreserveSig = true)]
    private static extern int WindowsCreateString([MarshalAs(UnmanagedType.LPWStr)] string sourceString, int length, out IntPtr hstring);

    [DllImport("combase.dll", PreserveSig = true)]
    private static extern int WindowsDeleteString(IntPtr hstring);

    [DllImport("combase.dll", PreserveSig = true)]
    private static extern int RoGetActivationFactory(IntPtr activatableClassId, ref Guid iid, out IntPtr factory);

    [DllImport("mmdevapi.dll", PreserveSig = true)]
    private static extern int ActivateAudioInterfaceAsync(
        [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
        ref Guid riid,
        IntPtr activationParams,
        IActivateAudioInterfaceCompletionHandler completionHandler,
        out IntPtr activationOperation);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left, Top, Right, Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public uint biSize;
        public int biWidth;
        public int biHeight;
        public ushort biPlanes;
        public ushort biBitCount;
        public uint biCompression;
        public uint biSizeImage;
        public int biXPelsPerMeter;
        public int biYPelsPerMeter;
        public uint biClrUsed;
        public uint biClrImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct D3D11_TEXTURE2D_DESC
    {
        public uint Width;
        public uint Height;
        public uint MipLevels;
        public uint ArraySize;
        public uint Format;
        public uint SampleDescCount;
        public uint SampleDescQuality;
        public uint Usage;
        public uint BindFlags;
        public uint CPUAccessFlags;
        public uint MiscFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct D3D11_MAPPED_SUBRESOURCE
    {
        public IntPtr pData;
        public uint RowPitch;
        public uint DepthPitch;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct AUDIOCLIENT_ACTIVATION_PARAMS
    {
        public int ActivationType;
        public uint TargetProcessId;
        public int ProcessLoopbackMode;
    }

    [ComImport]
    [Guid("41D949AB-9862-444A-80F6-C261334DA5EB")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IActivateAudioInterfaceCompletionHandler
    {
        [PreserveSig]
        int ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation);
    }

    [ComImport]
    [Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IActivateAudioInterfaceAsyncOperation
    {
        [PreserveSig]
        int GetActivateResult(out int activateResult, out IntPtr activatedInterface);
    }

    [ComImport]
    [Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAgileObject { }

    private sealed class CompletionHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        public readonly TaskCompletionSource<IntPtr> Tcs = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public int ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation)
        {
            try
            {
                int hr = activateOperation.GetActivateResult(out int resHr, out IntPtr ppv);
                if (hr >= 0 && resHr >= 0 && ppv != IntPtr.Zero)
                    Tcs.TrySetResult(ppv);
                else
                    Tcs.TrySetException(new COMException("ActivateAudioInterfaceAsync falhou", resHr < 0 ? resHr : hr));
            }
            catch (Exception ex)
            {
                Tcs.TrySetException(ex);
            }
            return 0;
        }
    }

    #endregion

    #region Vtable Helpers

    private static unsafe IntPtr VtblFn(IntPtr comPtr, int slot) => (*(IntPtr**)comPtr)[slot];

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnCreateForWindow(IntPtr thisPtr, IntPtr hwnd, ref Guid iid, out IntPtr item);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnGetDxgiInterface(IntPtr thisPtr, ref Guid iid, out IntPtr iface);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate void FnTexGetDesc(IntPtr thisPtr, out D3D11_TEXTURE2D_DESC desc);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private unsafe delegate int FnCreateTexture2D(IntPtr thisPtr, D3D11_TEXTURE2D_DESC* pDesc, IntPtr pInit, out IntPtr ppTex);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate void FnCopyResource(IntPtr thisPtr, IntPtr pDst, IntPtr pSrc);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnMap(IntPtr thisPtr, IntPtr pRes, uint subres, uint mapType, uint mapFlags, out D3D11_MAPPED_SUBRESOURCE mapped);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate void FnUnmap(IntPtr thisPtr, IntPtr pRes, uint subres);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private delegate bool FnSetMultithreadProtected(IntPtr thisPtr, [MarshalAs(UnmanagedType.Bool)] bool bMTProtect);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnAudioInitialize(IntPtr thisPtr, int shareMode, uint flags, long bufDur, long periodicity, IntPtr pFmt, IntPtr sessionGuid);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnAudioStart(IntPtr thisPtr);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnAudioStop(IntPtr thisPtr);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnAudioGetService(IntPtr thisPtr, ref Guid riid, out IntPtr ppv);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnGetNextPacketSize(IntPtr thisPtr, out uint frames);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnGetBuffer(IntPtr thisPtr, out IntPtr pData, out uint frames, out uint flags, out ulong devPos, out ulong qpcPos);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int FnReleaseBuffer(IntPtr thisPtr, uint framesRead);

    #endregion

    private static (int pid, IntPtr hwnd, bool isFrameWindow) FindReceiverWindow(IntPtr forcedHwnd)
    {
        if (forcedHwnd != IntPtr.Zero && IsWindow(forcedHwnd))
        {
            GetWindowThreadProcessId(forcedHwnd, out uint fpid);
            return ((int)fpid, forcedHwnd, false);
        }

        var procs = Process.GetProcessesByName("Receiver");
        var receiverPids = new HashSet<uint>();
        int primaryPid = 0;
        foreach (var p in procs)
        {
            try
            {
                receiverPids.Add((uint)p.Id);
                if (primaryPid == 0) primaryPid = p.Id;
            }
            catch { }
            finally { p.Dispose(); }
        }

        IntPtr foundFrame = IntPtr.Zero;
        IntPtr foundDirect = IntPtr.Zero;
        IntPtr foundByTitle = IntPtr.Zero;
        int resolvedPid = primaryPid;

        EnumWindows((hwnd, _) =>
        {
            if (!IsWindowVisible(hwnd)) return true;
            GetWindowThreadProcessId(hwnd, out uint wpid);
            var cls = new StringBuilder(128);
            GetClassName(hwnd, cls, cls.Capacity);
            var clsName = cls.ToString();

            if (receiverPids.Contains(wpid))
            {
                if (GetWindowRect(hwnd, out var wr) && (wr.Right - wr.Left) >= 160 && (wr.Bottom - wr.Top) >= 120)
                {
                    // O Receiver tem várias janelas (inclusive filhos/ocultas). Não pare no
                    // primeiro HWND: prefira o ApplicationFrameWindow do app, que é o que
                    // o WGC entrega com imagem; uma janela filha pode render black frame.
                    if (foundDirect == IntPtr.Zero) {
                        foundDirect = hwnd;
                        resolvedPid = (int)wpid;
                    }
                    return true;
                }
            }

            if (clsName == "ApplicationFrameWindow" && receiverPids.Count > 0)
            {
                bool matchesChild = false;
                EnumChildWindows(hwnd, (chwnd, __) =>
                {
                    GetWindowThreadProcessId(chwnd, out uint cpid);
                    if (receiverPids.Contains(cpid))
                    {
                        matchesChild = true;
                        resolvedPid = (int)cpid;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
                if (matchesChild)
                {
                    foundFrame = hwnd;
                    return false;
                }
            }

            // Só aceita o frame por título quando existe um Receiver.exe real.
            // Uma janela "Conectar"/"Vídeo sem Fio" órfã não é capturável pelo WGC
            // e fazia o bridge falhar com "Parâmetro incorreto" antes de abrir o receptor.
            if (clsName == "ApplicationFrameWindow" && receiverPids.Count > 0)
            {
                var txt = new StringBuilder(256);
                GetWindowText(hwnd, txt, txt.Capacity);
                var title = txt.ToString();
                if (title.Contains("Vídeo sem Fio", StringComparison.OrdinalIgnoreCase)
                    || title.Contains("Video sem Fio", StringComparison.OrdinalIgnoreCase)
                    || title.Contains("Tela sem fio", StringComparison.OrdinalIgnoreCase)
                    || title.Contains("Wireless Display", StringComparison.OrdinalIgnoreCase)
                    || title.Equals("Conectar", StringComparison.OrdinalIgnoreCase)
                    || title.Equals("Connect", StringComparison.OrdinalIgnoreCase))
                {
                    foundByTitle = hwnd;
                }
            }
            return true;
        }, IntPtr.Zero);

        if (foundFrame != IntPtr.Zero) return (resolvedPid, foundFrame, true);
        if (foundDirect != IntPtr.Zero) return (resolvedPid, foundDirect, false);
        if (foundByTitle != IntPtr.Zero) return (resolvedPid, foundByTitle, true);
        return (primaryPid, IntPtr.Zero, false);
    }

    private static void LaunchWindowsReceiver()
    {
        Process.Start(new ProcessStartInfo("explorer.exe", ReceiverAumid)
        {
            UseShellExecute = true,
        });
    }

    private static unsafe (IntPtr d3dDevice, IntPtr d3dContext, IDirect3DDevice winRtDevice) CreateD3dDevice()
    {
        uint* fls = stackalloc uint[] { 0xb000u, 0xa100u };
        int hr = D3D11CreateDevice(IntPtr.Zero, D3dDriverTypeHardware, IntPtr.Zero, D3d11CreateDeviceBgraSupport, fls, 2, D3d11SdkVersion, out IntPtr dev, out _, out IntPtr ctx);
        if (hr < 0 || dev == IntPtr.Zero)
        {
            hr = D3D11CreateDevice(IntPtr.Zero, D3dDriverTypeWarp, IntPtr.Zero, D3d11CreateDeviceBgraSupport, fls, 2, D3d11SdkVersion, out dev, out _, out ctx);
        }
        if (hr < 0 || dev == IntPtr.Zero) Marshal.ThrowExceptionForHR(hr);

        Guid dxgiGuid = IidDxgiDevice;
        Marshal.ThrowExceptionForHR(Marshal.QueryInterface(dev, ref dxgiGuid, out IntPtr dxgiDev));
        try
        {
            Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgiDev, out IntPtr rtPtr));
            try
            {
                Guid iidD3dDev = IidDirect3DDevice;
                Marshal.ThrowExceptionForHR(Marshal.QueryInterface(rtPtr, ref iidD3dDev, out IntPtr d3dRtPtr));
                try
                {
                    var winRtDevice = WinRT.MarshalInterface<IDirect3DDevice>.FromAbi(d3dRtPtr);
                    return (dev, ctx, winRtDevice);
                }
                finally
                {
                    Marshal.Release(d3dRtPtr);
                }
            }
            finally
            {
                Marshal.Release(rtPtr);
            }
        }
        finally
        {
            Marshal.Release(dxgiDev);
        }
    }

    private static GraphicsCaptureItem CreateCaptureItemForWindow(IntPtr hwnd)
    {
        const string className = "Windows.Graphics.Capture.GraphicsCaptureItem";
        Marshal.ThrowExceptionForHR(WindowsCreateString(className, className.Length, out IntPtr hstr));
        try
        {
            Guid iidInterop = IidGraphicsCaptureItemInterop;
            Marshal.ThrowExceptionForHR(RoGetActivationFactory(hstr, ref iidInterop, out IntPtr interopPtr));
            try
            {
                var createFn = Marshal.GetDelegateForFunctionPointer<FnCreateForWindow>(VtblFn(interopPtr, 3));
                Guid iidItem = IidGraphicsCaptureItem;
                Marshal.ThrowExceptionForHR(createFn(interopPtr, hwnd, ref iidItem, out IntPtr itemPtr));
                try
                {
                    return WinRT.MarshalInspectable<GraphicsCaptureItem>.FromAbi(itemPtr);
                }
                finally
                {
                    Marshal.Release(itemPtr);
                }
            }
            finally
            {
                Marshal.Release(interopPtr);
            }
        }
        finally
        {
            WindowsDeleteString(hstr);
        }
    }

    private static IntPtr GetTextureFromSurface(IDirect3DSurface surface)
    {
        IntPtr surfAbi = WinRT.MarshalInterface<IDirect3DSurface>.FromManaged(surface);
        try
        {
            Guid iidAccess = IidDxgiInterfaceAccess;
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(surfAbi, ref iidAccess, out IntPtr accessPtr));
            try
            {
                var getIf = Marshal.GetDelegateForFunctionPointer<FnGetDxgiInterface>(VtblFn(accessPtr, 3));
                Guid iidTex = IidD3d11Texture2D;
                Marshal.ThrowExceptionForHR(getIf(accessPtr, ref iidTex, out IntPtr texPtr));
                return texPtr;
            }
            finally
            {
                Marshal.Release(accessPtr);
            }
        }
        finally
        {
            if (surfAbi != IntPtr.Zero) Marshal.Release(surfAbi);
        }
    }

    private static unsafe void ScaleBgraLetterbox(
        byte* srcBase, uint srcPitch, int srcW, int srcH, int cropTop,
        byte[] dst, int dstW, int dstH)
    {
        int effH = Math.Max(1, srcH - cropTop);
        if (srcW <= 0 || effH <= 0) return;

        fixed (byte* dstPtr = dst)
        {
            double scale = Math.Min((double)dstW / srcW, (double)dstH / effH);
            int drawW = Math.Max(1, (int)Math.Round(srcW * scale));
            int drawH = Math.Max(1, (int)Math.Round(effH * scale));
            int offX = (dstW - drawW) / 2;
            int offY = (dstH - drawH) / 2;

            // Zera barra preta com alpha 255
            uint* d32 = (uint*)dstPtr;
            int totalPx = dstW * dstH;
            for (int i = 0; i < totalPx; i++) d32[i] = 0xFF000000u;

            for (int y = 0; y < drawH; y++)
            {
                // Fonte e destino em ponto fixo 8.8; amostragem bilinear reduz o
                // serrilhado/blur do nearest que deixava a captura do celular feia.
                int syFix = cropTop * 256 + (int)((long)y * effH * 256 / drawH);
                int sy = syFix >> 8;
                int fy = syFix & 255;
                int sy1 = Math.Min(srcH - 1, sy + 1);
                if (sy >= srcH) sy = srcH - 1;
                uint* row0 = (uint*)(srcBase + (long)sy * srcPitch);
                uint* row1 = (uint*)(srcBase + (long)sy1 * srcPitch);
                uint* dstRow = d32 + (long)(offY + y) * dstW + offX;
                for (int x = 0; x < drawW; x++)
                {
                    int sxFix = (int)((long)x * srcW * 256 / drawW);
                    int sx = sxFix >> 8;
                    int fx = sxFix & 255;
                    int sx1 = Math.Min(srcW - 1, sx + 1);
                    if (sx >= srcW) sx = srcW - 1;
                    int w00 = (256 - fx) * (256 - fy);
                    int w10 = fx * (256 - fy);
                    int w01 = (256 - fx) * fy;
                    int w11 = fx * fy;
                    uint p00 = row0[sx], p10 = row0[sx1], p01 = row1[sx], p11 = row1[sx1];
                    int b = ((int)(p00 & 0xFF) * w00 + (int)(p10 & 0xFF) * w10 + (int)(p01 & 0xFF) * w01 + (int)(p11 & 0xFF) * w11) >> 16;
                    int g = ((int)((p00 >> 8) & 0xFF) * w00 + (int)((p10 >> 8) & 0xFF) * w10 + (int)((p01 >> 8) & 0xFF) * w01 + (int)((p11 >> 8) & 0xFF) * w11) >> 16;
                    int r = ((int)((p00 >> 16) & 0xFF) * w00 + (int)((p10 >> 16) & 0xFF) * w10 + (int)((p01 >> 16) & 0xFF) * w01 + (int)((p11 >> 16) & 0xFF) * w11) >> 16;
                    dstRow[x] = 0xFF000000u | ((uint)r << 16) | ((uint)g << 8) | (uint)b;
                }
            }
        }
    }

    private static unsafe IntPtr CreateStagingTexture(FnCreateTexture2D createTex, IntPtr d3dDev, uint w, uint h, uint fmt)
    {
        var stDesc = new D3D11_TEXTURE2D_DESC
        {
            Width = w,
            Height = h,
            MipLevels = 1,
            ArraySize = 1,
            Format = fmt,
            SampleDescCount = 1,
            SampleDescQuality = 0,
            Usage = 3, // D3D11_USAGE_STAGING
            BindFlags = 0,
            CPUAccessFlags = 0x20000, // D3D11_CPU_ACCESS_READ
            MiscFlags = 0,
        };
        Marshal.ThrowExceptionForHR(createTex(d3dDev, &stDesc, IntPtr.Zero, out IntPtr tex));
        return tex;
    }

    private static unsafe void InitBlackBgraFrame(byte[] buf, int pixelCount)
    {
        fixed (byte* pf = buf)
        {
            uint* u = (uint*)pf;
            for (int i = 0; i < pixelCount; i++) u[i] = 0xFF000000u;
        }
    }

    private static unsafe void ScaleMappedFrame(
        D3D11_MAPPED_SUBRESOURCE mapped, int srcW, int srcH, int cropTop,
        byte[] dst, int dstW, int dstH)
    {
        ScaleBgraLetterbox((byte*)mapped.pData, mapped.RowPitch, srcW, srcH, cropTop, dst, dstW, dstH);
    }

    private static unsafe void ScaleRawBgraFrame(
        IntPtr srcPtr, uint srcPitch, int srcW, int srcH, int cropTop,
        byte[] dst, int dstW, int dstH)
    {
        ScaleBgraLetterbox((byte*)srcPtr, srcPitch, srcW, srcH, cropTop, dst, dstW, dstH);
    }
    private static async Task<IntPtr> ActivateProcessLoopbackAsync(uint targetPid)
    {
        var actParams = new AUDIOCLIENT_ACTIVATION_PARAMS
        {
            ActivationType = 1, // AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
            TargetProcessId = targetPid,
            ProcessLoopbackMode = 0, // INCLUDE_TARGET_PROCESS_TREE
        };
        int cbParams = Marshal.SizeOf<AUDIOCLIENT_ACTIVATION_PARAMS>();
        IntPtr pParams = Marshal.AllocHGlobal(cbParams);
        Marshal.StructureToPtr(actParams, pParams, false);

        int pvSize = 24;
        IntPtr pProp = Marshal.AllocHGlobal(pvSize);
        var pvBytes = new byte[pvSize];
        BitConverter.GetBytes((ushort)65).CopyTo(pvBytes, 0); // VT_BLOB = 65
        BitConverter.GetBytes((uint)cbParams).CopyTo(pvBytes, 8);
        BitConverter.GetBytes(pParams.ToInt64()).CopyTo(pvBytes, 16);
        Marshal.Copy(pvBytes, 0, pProp, pvSize);

        var handler = new CompletionHandler();
        Guid iidClient = IidAudioClient;
        IntPtr asyncOp = IntPtr.Zero;
        try
        {
            Marshal.ThrowExceptionForHR(ActivateAudioInterfaceAsync(
                VirtualAudioDeviceProcessLoopback, ref iidClient, pProp, handler, out asyncOp));
            using var timeoutCts = new CancellationTokenSource(4000);
            var completed = await Task.WhenAny(handler.Tcs.Task, Task.Delay(4000, timeoutCts.Token));
            if (completed != handler.Tcs.Task)
                throw new TimeoutException("Timeout ativando WASAPI Process Loopback.");
            return await handler.Tcs.Task;
        }
        finally
        {
            if (asyncOp != IntPtr.Zero) Marshal.Release(asyncOp);
            Marshal.FreeHGlobal(pProp);
            Marshal.FreeHGlobal(pParams);
        }
    }

    public static async Task<int> RunCaptureAsync(
        int videoPort, int audioPort, int width, int height, int fps,
        int parentPid, bool launch, bool keepBehind, bool closeOnStop, IntPtr forcedHwnd,
        Action<object> emitJson)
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
            catch { cts.Cancel(); }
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

        // Inicia listeners TCP locais que entregam rawvideo BGRA e PCM s16le ao FFmpeg
        var videoListener = new TcpListener(IPAddress.Loopback, videoPort);
        var audioListener = new TcpListener(IPAddress.Loopback, audioPort);
        videoListener.Start();
        audioListener.Start();

        using var regCancel = cts.Token.Register(() =>
        {
            try { videoListener.Stop(); } catch { }
            try { audioListener.Stop(); } catch { }
        });

        emitJson(new { @event = "listening", mode = "windows-wgc", videoPort, audioPort, width, height, fps });

        var (rxPid, rxHwnd, isFrame) = FindReceiverWindow(forcedHwnd);
        if (rxHwnd == IntPtr.Zero && launch)
        {
            try { LaunchWindowsReceiver(); } catch (Exception ex)
            {
                emitJson(new { @event = "error", message = "Falha ao abrir Receptor do Windows: " + ex.Message });
                cts.Cancel();
            }
            for (int i = 0; i < 48 && rxHwnd == IntPtr.Zero && !cts.IsCancellationRequested; i++)
            {
                await Task.Delay(250, cts.Token).ContinueWith(_ => { });
                (rxPid, rxHwnd, isFrame) = FindReceiverWindow(forcedHwnd);
            }
        }

        if (rxHwnd == IntPtr.Zero)
        {
            if (!cts.IsCancellationRequested)
                emitJson(new { @event = "error", message = "Janela do receptor Vídeo sem Fio do Windows não encontrada." });
            try { videoListener.Stop(); } catch { }
            try { audioListener.Stop(); } catch { }
            emitJson(new { @event = "stopped" });
            return 1;
        }

        if (IsIconic(rxHwnd)) ShowWindow(rxHwnd, 9); // SW_RESTORE
        if (keepBehind)
        {
            SetWindowPos(rxHwnd, HwndBottom, 0, 0, 0, 0, SwpNomove | SwpNosize | SwpNoactivate);
        }

        int frameBytes = width * height * 4;
        var frontFrame = new byte[frameBytes];
        // Inicializa primeiro frame preto opaco para evitar stall antes do 1º FrameArrived
        InitBlackBgraFrame(frontFrame, width * height);
        var frameLock = new object();
        long capturedFrames = 0;

        IntPtr d3dDev = IntPtr.Zero;
        IntPtr d3dCtx = IntPtr.Zero;
        IntPtr stagingTex = IntPtr.Zero;
        uint stagingW = 0, stagingH = 0, stagingFmt = 0;
        IDirect3DDevice? winRtDev = null;
        Direct3D11CaptureFramePool? framePool = null;
        GraphicsCaptureSession? captureSession = null;
        var poolLock = new object();
        bool disposed = false;
        string videoMode = "wgc";
        string? wgcFallbackReason = null;
        Task? printWindowTask = null;

        try
        {
            var tmpFrame = new byte[frameBytes];
            try
            {
                (d3dDev, d3dCtx, winRtDev) = CreateD3dDevice();
                // Habilita proteção multithread D3D11 exigida pelo WGC FreeThreaded
                var iidMultithread = new Guid("9B7E4E00-342C-4106-A19F-4F2704F689F0");
                if (Marshal.QueryInterface(d3dDev, ref iidMultithread, out IntPtr mtPtr) >= 0 && mtPtr != IntPtr.Zero)
                {
                    try
                    {
                        Marshal.GetDelegateForFunctionPointer<FnSetMultithreadProtected>(VtblFn(mtPtr, 5))(mtPtr, true);
                    }
                    finally { Marshal.Release(mtPtr); }
                }
                var item = CreateCaptureItemForWindow(rxHwnd);
                var capSize = item.Size;
                if (capSize.Width <= 0 || capSize.Height <= 0)
                    capSize = new Windows.Graphics.SizeInt32(Math.Max(16, width), Math.Max(16, height));
                var createTex = Marshal.GetDelegateForFunctionPointer<FnCreateTexture2D>(VtblFn(d3dDev, 5));
                var copyRes = Marshal.GetDelegateForFunctionPointer<FnCopyResource>(VtblFn(d3dCtx, 47));
                var mapFn = Marshal.GetDelegateForFunctionPointer<FnMap>(VtblFn(d3dCtx, 14));
                var unmapFn = Marshal.GetDelegateForFunctionPointer<FnUnmap>(VtblFn(d3dCtx, 15));

                framePool = Direct3D11CaptureFramePool.CreateFreeThreaded(
                    winRtDev, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, capSize);
                captureSession = framePool.CreateCaptureSession(item);
                try { captureSession.IsCursorCaptureEnabled = false; } catch { }

                framePool.FrameArrived += (sender, _) =>
                {
                    lock (poolLock)
                    {
                        if (disposed || cts.IsCancellationRequested) return;
                        using var frame = sender.TryGetNextFrame();
                        if (frame == null) return;
                        if (frame.ContentSize.Width != stagingW || frame.ContentSize.Height != stagingH)
                        {
                            if (frame.ContentSize.Width > 0 && frame.ContentSize.Height > 0)
                                sender.Recreate(winRtDev, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, frame.ContentSize);
                        }

                        IntPtr srcTex = IntPtr.Zero;
                        try
                        {
                            srcTex = GetTextureFromSurface(frame.Surface);
                            var getDesc = Marshal.GetDelegateForFunctionPointer<FnTexGetDesc>(VtblFn(srcTex, 10));
                            getDesc(srcTex, out var desc);

                            if (desc.Width == 0 || desc.Height == 0) return;
                            if (stagingTex == IntPtr.Zero || stagingW != desc.Width || stagingH != desc.Height || stagingFmt != desc.Format)
                            {
                                if (stagingTex != IntPtr.Zero) { Marshal.Release(stagingTex); stagingTex = IntPtr.Zero; }
                                stagingTex = CreateStagingTexture(createTex, d3dDev, desc.Width, desc.Height, desc.Format);
                                stagingW = desc.Width;
                                stagingH = desc.Height;
                                stagingFmt = desc.Format;
                            }

                            copyRes(d3dCtx, stagingTex, srcTex);
                            if (mapFn(d3dCtx, stagingTex, 0, 1 /*D3D11_MAP_READ*/, 0, out var mapped) >= 0)
                            {
                                try
                                {
                                    int cropTop = (isFrame && desc.Height > 200) ? 32 : 0;
                                    ScaleMappedFrame(mapped, (int)desc.Width, (int)desc.Height, cropTop, tmpFrame, width, height);
                                    lock (frameLock)
                                    {
                                        Buffer.BlockCopy(tmpFrame, 0, frontFrame, 0, frameBytes);
                                        if (Interlocked.Increment(ref capturedFrames) == 1)
                                        {
                                            emitJson(new { @event = "streaming", frames = 1, video = "wgc" });
                                        }
                                    }
                                }
                                finally
                                {
                                    unmapFn(d3dCtx, stagingTex, 0);
                                }
                            }
                        }
                        catch { }
                        finally
                        {
                            if (srcTex != IntPtr.Zero) Marshal.Release(srcTex);
                        }
                    }
                };

                captureSession.StartCapture();
                videoMode = "wgc";
            }
            catch (Exception wgcEx)
            {
                lock (poolLock) { disposed = true; }
                try { captureSession?.Dispose(); } catch { }
                try { framePool?.Dispose(); } catch { }
                captureSession = null;
                framePool = null;
                if (stagingTex != IntPtr.Zero) { Marshal.Release(stagingTex); stagingTex = IntPtr.Zero; }
                if (d3dCtx != IntPtr.Zero) { Marshal.Release(d3dCtx); d3dCtx = IntPtr.Zero; }
                if (d3dDev != IntPtr.Zero) { Marshal.Release(d3dDev); d3dDev = IntPtr.Zero; }
                try { winRtDev?.Dispose(); } catch { }
                winRtDev = null;
                wgcFallbackReason = wgcEx.Message;
                videoMode = "printwindow";
            }

            if (videoMode == "printwindow")
            {
                printWindowTask = Task.Run(async () =>
                {
                    IntPtr screenDc = GetDC(IntPtr.Zero);
                    IntPtr memDc = CreateCompatibleDC(screenDc);
                    IntPtr hBmp = IntPtr.Zero;
                    IntPtr oldBmp = IntPtr.Zero;
                    IntPtr dibBits = IntPtr.Zero;
                    int dibW = 0, dibH = 0;
                    var pwTmp = new byte[frameBytes];
                    double intervalMs = 1000.0 / Math.Max(1, fps);
                    var sw = Stopwatch.StartNew();
                    long tick = 0;
                    try
                    {
                        while (!cts.IsCancellationRequested && IsWindow(rxHwnd))
                        {
                            if (GetWindowRect(rxHwnd, out var wr))
                            {
                                int winW = wr.Right - wr.Left;
                                int winH = wr.Bottom - wr.Top;
                                if (winW >= 16 && winH >= 16)
                                {
                                    if (hBmp == IntPtr.Zero || winW != dibW || winH != dibH)
                                    {
                                        if (oldBmp != IntPtr.Zero) { SelectObject(memDc, oldBmp); oldBmp = IntPtr.Zero; }
                                        if (hBmp != IntPtr.Zero) { DeleteObject(hBmp); hBmp = IntPtr.Zero; }
                                        var bmi = new BITMAPINFOHEADER
                                        {
                                            biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
                                            biWidth = winW,
                                            biHeight = -winH, // top-down BGRA
                                            biPlanes = 1,
                                            biBitCount = 32,
                                            biCompression = 0, // BI_RGB
                                        };
                                        hBmp = CreateDIBSection(memDc, ref bmi, 0, out dibBits, IntPtr.Zero, 0);
                                        if (hBmp != IntPtr.Zero)
                                        {
                                            oldBmp = SelectObject(memDc, hBmp);
                                            dibW = winW;
                                            dibH = winH;
                                        }
                                    }

                                    if (hBmp != IntPtr.Zero && dibBits != IntPtr.Zero && PrintWindow(rxHwnd, memDc, 2 /*PW_RENDERFULLCONTENT*/))
                                    {
                                        int cropTop = (isFrame && winH > 200) ? 32 : 0;
                                        ScaleRawBgraFrame(dibBits, (uint)(winW * 4), winW, winH, cropTop, pwTmp, width, height);
                                        lock (frameLock)
                                        {
                                            Buffer.BlockCopy(pwTmp, 0, frontFrame, 0, frameBytes);
                                            if (Interlocked.Increment(ref capturedFrames) == 1)
                                            {
                                                emitJson(new { @event = "streaming", frames = 1, video = "printwindow" });
                                            }
                                        }
                                    }
                                }
                            }
                            tick++;
                            int waitMs = (int)Math.Floor(tick * intervalMs - sw.Elapsed.TotalMilliseconds);
                            if (waitMs > 1) await Task.Delay(waitMs, cts.Token);
                        }
                    }
                    catch (OperationCanceledException) { }
                    catch { }
                    finally
                    {
                        if (oldBmp != IntPtr.Zero) SelectObject(memDc, oldBmp);
                        if (hBmp != IntPtr.Zero) DeleteObject(hBmp);
                        if (memDc != IntPtr.Zero) DeleteDC(memDc);
                        if (screenDc != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screenDc);
                    }
                }, cts.Token);
            }

            // Prepara captura de áudio WASAPI Process Loopback para o PID de Receiver.exe
            IntPtr audioClient = IntPtr.Zero;
            IntPtr audioCapClient = IntPtr.Zero;
            string audioMode = "silence";
            if (rxPid > 0)
            {
                try
                {
                    audioClient = await ActivateProcessLoopbackAsync((uint)rxPid);
                    var wfx = new WAVEFORMATEX
                    {
                        wFormatTag = 1, // PCM
                        nChannels = 2,
                        nSamplesPerSec = 48000,
                        wBitsPerSample = 16,
                        nBlockAlign = 4,
                        nAvgBytesPerSec = 48000 * 4,
                        cbSize = 0,
                    };
                    IntPtr pWfx = Marshal.AllocHGlobal(Marshal.SizeOf<WAVEFORMATEX>());
                    try
                    {
                        Marshal.StructureToPtr(wfx, pWfx, false);
                        var initFn = Marshal.GetDelegateForFunctionPointer<FnAudioInitialize>(VtblFn(audioClient, 3));
                        uint flags = AudclntStreamFlagsLoopback | AudclntStreamFlagsAutoConvertPcm | AudclntStreamFlagsSrcDefaultQuality;
                        Marshal.ThrowExceptionForHR(initFn(audioClient, 0 /*SHARED*/, flags, 2_000_000 /*200ms*/, 0, pWfx, IntPtr.Zero));
                    }
                    finally { Marshal.FreeHGlobal(pWfx); }

                    var getSvc = Marshal.GetDelegateForFunctionPointer<FnAudioGetService>(VtblFn(audioClient, 14));
                    Guid iidCap = IidAudioCaptureClient;
                    Marshal.ThrowExceptionForHR(getSvc(audioClient, ref iidCap, out audioCapClient));
                    var startAud = Marshal.GetDelegateForFunctionPointer<FnAudioStart>(VtblFn(audioClient, 10));
                    Marshal.ThrowExceptionForHR(startAud(audioClient));
                    audioMode = "process-loopback";
                }
                catch
                {
                    if (audioCapClient != IntPtr.Zero) { Marshal.Release(audioCapClient); audioCapClient = IntPtr.Zero; }
                    if (audioClient != IntPtr.Zero) { Marshal.Release(audioClient); audioClient = IntPtr.Zero; }
                    audioMode = "silence";
                }
            }

            emitJson(new { @event = "receiver_ready", pid = rxPid, hwnd = rxHwnd.ToInt64(), width, height, audio = audioMode, video = videoMode, wgcFallback = wgcFallbackReason });

            // Task de envio de vídeo cadenciado no framerate pedido
            var videoTask = Task.Run(async () =>
            {
                var sendBuf = new byte[frameBytes];
                while (!cts.IsCancellationRequested)
                {
                    TcpClient? client = null;
                    try
                    {
                        client = await videoListener.AcceptTcpClientAsync(cts.Token);
                        client.NoDelay = true;
                        using var stream = client.GetStream();
                        double intervalMs = 1000.0 / Math.Max(1, fps);
                        var sw = Stopwatch.StartNew();
                        long tick = 0;
                        while (!cts.IsCancellationRequested)
                        {
                            lock (frameLock) Buffer.BlockCopy(frontFrame, 0, sendBuf, 0, frameBytes);
                            await stream.WriteAsync(sendBuf, 0, frameBytes, cts.Token);
                            tick++;
                            double targetMs = tick * intervalMs;
                            int waitMs = (int)Math.Floor(targetMs - sw.Elapsed.TotalMilliseconds);
                            if (waitMs > 1) await Task.Delay(waitMs, cts.Token);
                        }
                    }
                    catch (OperationCanceledException) { break; }
                    catch { }
                    finally { try { client?.Dispose(); } catch { } }
                }
            }, cts.Token);

            // Task de envio de áudio (Process Loopback ou silêncio síncrono 20ms = 3840 bytes)
            var audioTask = Task.Run(async () =>
            {
                const int chunkMs = 20;
                const int silentBytes = (48000 * chunkMs / 1000) * 4;
                var silent = new byte[silentBytes];
                var getNext = audioCapClient != IntPtr.Zero ? Marshal.GetDelegateForFunctionPointer<FnGetNextPacketSize>(VtblFn(audioCapClient, 5)) : null;
                var getBuf = audioCapClient != IntPtr.Zero ? Marshal.GetDelegateForFunctionPointer<FnGetBuffer>(VtblFn(audioCapClient, 3)) : null;
                var relBuf = audioCapClient != IntPtr.Zero ? Marshal.GetDelegateForFunctionPointer<FnReleaseBuffer>(VtblFn(audioCapClient, 4)) : null;

                while (!cts.IsCancellationRequested)
                {
                    TcpClient? client = null;
                    try
                    {
                        client = await audioListener.AcceptTcpClientAsync(cts.Token);
                        client.NoDelay = true;
                        using var stream = client.GetStream();
                        while (!cts.IsCancellationRequested)
                        {
                            bool sentReal = false;
                            if (getNext != null && getBuf != null && relBuf != null)
                            {
                                try
                                {
                                    while (!cts.IsCancellationRequested && getNext(audioCapClient, out uint pktFrames) >= 0 && pktFrames > 0)
                                    {
                                        if (getBuf(audioCapClient, out IntPtr dataPtr, out uint numFrames, out uint flags, out _, out _) < 0)
                                            break;
                                        try
                                        {
                                            int byteLen = (int)numFrames * 4;
                                            if (byteLen > 0)
                                            {
                                                var pcm = new byte[byteLen];
                                                if ((flags & 0x2 /*AUDCLNT_BUFFERFLAGS_SILENT*/) == 0 && dataPtr != IntPtr.Zero)
                                                    Marshal.Copy(dataPtr, pcm, 0, byteLen);
                                                await stream.WriteAsync(pcm, 0, byteLen, cts.Token);
                                                sentReal = true;
                                            }
                                        }
                                        finally { relBuf(audioCapClient, numFrames); }
                                    }
                                }
                                catch { }
                            }
                            if (!sentReal)
                            {
                                await stream.WriteAsync(silent, 0, silentBytes, cts.Token);
                            }
                            await Task.Delay(chunkMs, cts.Token);
                        }
                    }
                    catch (OperationCanceledException) { break; }
                    catch { }
                    finally { try { client?.Dispose(); } catch { } }
                }
            }, cts.Token);

            // Monitora se o usuário fechou manualmente a janela do Receptor do Windows
            while (!cts.IsCancellationRequested)
            {
                await Task.Delay(1000, cts.Token).ContinueWith(_ => { });
                if (!IsWindow(rxHwnd))
                {
                    emitJson(new { @event = "receiver_closed" });
                    cts.Cancel();
                    break;
                }
            }

            lock (poolLock) { disposed = true; }
            try { captureSession?.Dispose(); } catch { }
            try { framePool?.Dispose(); } catch { }
            try
            {
                if (audioClient != IntPtr.Zero)
                {
                    Marshal.GetDelegateForFunctionPointer<FnAudioStop>(VtblFn(audioClient, 11))(audioClient);
                }
            }
            catch { }
            if (audioCapClient != IntPtr.Zero) Marshal.Release(audioCapClient);
            if (audioClient != IntPtr.Zero) Marshal.Release(audioClient);
            if (printWindowTask != null) { try { await printWindowTask; } catch { } }
            try { await videoTask; } catch { }
            try { await audioTask; } catch { }
        }
        catch (Exception ex)
        {
            emitJson(new { @event = "error", message = ex.Message, detail = ex.GetType().Name + ": " + ex.Message });
        }
        finally
        {
            if (stagingTex != IntPtr.Zero) Marshal.Release(stagingTex);
            if (d3dCtx != IntPtr.Zero) Marshal.Release(d3dCtx);
            if (d3dDev != IntPtr.Zero) Marshal.Release(d3dDev);
            winRtDev?.Dispose();
            try { videoListener.Stop(); } catch { }
            try { audioListener.Stop(); } catch { }
            if (closeOnStop)
            {
                foreach (var p in Process.GetProcessesByName("Receiver"))
                {
                    try { p.Kill(); } catch { }
                    finally { p.Dispose(); }
                }
            }
        }

        emitJson(new { @event = "stopped" });
        return 0;
    }
}
