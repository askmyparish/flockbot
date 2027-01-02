using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;

namespace Flockbot;

/// Checks a downloaded update against this copy's own signature. Velopack only
/// compares the package with a checksum from the same feed release, so anyone
/// who can upload to that release could otherwise ship code every copy runs.
static class Publisher
{
    /// Whether every file the package would install, apart from its version
    /// file, carries a valid Authenticode signature from this copy's publisher.
    /// An unsigned copy, such as a local test build, accepts no update.
    public static bool Signed(string package)
    {
        var expected = Environment.ProcessPath is { } self ? SignerOf(self) : null;
        if (expected == null) return false;
        var folder = Directory.CreateTempSubdirectory("flockbot-update-");
        try
        {
            using var archive = ZipFile.OpenRead(package);
            var files = 0;
            foreach (var entry in archive.Entries)
            {
                if (Installs(entry.FullName) is not { } installs) return false;
                if (!installs) continue;
                // Numbered names keep the archive's paths out of the temp folder.
                var file = Path.Combine(folder.FullName, $"{files++}{Path.GetExtension(entry.Name)}");
                entry.ExtractToFile(file);
                if (SignerOf(file) != expected) return false;
            }
            return files > 0;
        }
        catch (Exception)
        {
            return false;
        }
        finally
        {
            try
            {
                folder.Delete(recursive: true);
            }
            catch (Exception)
            {
                // A leftover temp folder is harmless.
            }
        }
    }

    /// Whether a package entry is a file Velopack installs, which must then be
    /// signed, or null when its name is one no package from vpk has. Velopack
    /// installs every file under lib/&lt;folder&gt;/, Update.exe included, and
    /// its updater may find that folder anywhere in a name. So a name with lib/
    /// after its start or in other letter case, or with an empty, "." or ".."
    /// part, refuses the whole package rather than going unchecked.
    internal static bool? Installs(string entry)
    {
        var name = entry.Replace('\\', '/');
        var folder = name.EndsWith('/');
        var parts = (folder ? name[..^1] : name).Split('/');
        if (parts.Any(part => part is "" or "." or ".." || part.Contains(':'))) return null;
        if (!name.StartsWith("lib/", StringComparison.Ordinal))
            return name.Contains("lib/", StringComparison.OrdinalIgnoreCase) ? null : false;
        return !folder && parts[^1] != "sq.version";
    }

    /// The signer's subject when Windows trusts the file's signature, else null.
    /// Artifact Signing renews its certificates every few days, so the subject,
    /// not a thumbprint, is what stays the same from release to release.
    static string? SignerOf(string path)
    {
        if (Verify(path) != 0) return null;
#pragma warning disable SYSLIB0057
        using var certificate = X509Certificate.CreateFromSignedFile(path);
#pragma warning restore SYSLIB0057
        return certificate.Subject;
    }

    static int Verify(string path)
    {
        var file = new TrustFile
        {
            Size = (uint)Marshal.SizeOf<TrustFile>(),
            Path = path,
            Handle = IntPtr.Zero,
            KnownSubject = IntPtr.Zero,
        };
        var pointer = Marshal.AllocHGlobal(Marshal.SizeOf<TrustFile>());
        Marshal.StructureToPtr(file, pointer, false);
        try
        {
            var data = new TrustData
            {
                Size = (uint)Marshal.SizeOf<TrustData>(),
                PolicyCallbackData = IntPtr.Zero,
                SipClientData = IntPtr.Zero,
                UIChoice = NoUI,
                RevocationChecks = RevokeWholeChain,
                UnionChoice = ChoiceFile,
                File = pointer,
                StateAction = StateVerify,
                StateData = IntPtr.Zero,
                UrlReference = IntPtr.Zero,
                ProvFlags = RevocationExcludeRoot,
                UIContext = 0,
                SignatureSettings = IntPtr.Zero,
            };
            var action = GenericVerifyV2;
            var result = WinVerifyTrust(IntPtr.Zero, ref action, ref data);
            data.StateAction = StateClose;
            WinVerifyTrust(IntPtr.Zero, ref action, ref data);
            return result;
        }
        finally
        {
            Marshal.DestroyStructure<TrustFile>(pointer);
            Marshal.FreeHGlobal(pointer);
        }
    }

    // WINTRUST_ACTION_GENERIC_VERIFY_V2: Authenticode with a trusted chain.
    static readonly Guid GenericVerifyV2 = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
    const uint NoUI = 2;
    const uint RevokeWholeChain = 1;
    const uint ChoiceFile = 1;
    const uint StateVerify = 1;
    const uint StateClose = 2;
    const uint RevocationExcludeRoot = 0x80;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct TrustFile
    {
        public uint Size;
        [MarshalAs(UnmanagedType.LPWStr)] public string Path;
        public IntPtr Handle;
        public IntPtr KnownSubject;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct TrustData
    {
        public uint Size;
        public IntPtr PolicyCallbackData;
        public IntPtr SipClientData;
        public uint UIChoice;
        public uint RevocationChecks;
        public uint UnionChoice;
        public IntPtr File;
        public uint StateAction;
        public IntPtr StateData;
        public IntPtr UrlReference;
        public uint ProvFlags;
        public uint UIContext;
        public IntPtr SignatureSettings;
    }

    [DllImport("wintrust.dll", ExactSpelling = true)]
    static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref TrustData data);
}
