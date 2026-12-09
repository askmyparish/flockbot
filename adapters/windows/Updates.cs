using System.Diagnostics;
using System.IO;
using System.Reflection;
using Velopack;

namespace Flockbot;

/// Installs updates from the feed release.sh publishes, the way Sparkle does
/// on the Mac: downloaded quietly while the window is open, installed when it
/// closes. Installing replaces the folder the connector runs from, which ends
/// any connector an assistant is running; the assistant starts it again.
static class Updates
{
    static readonly string Feed = typeof(Updates).Assembly
        .GetCustomAttributes<AssemblyMetadataAttribute>()
        .First(attribute => attribute.Key == "UpdateFeed").Value!;

    static readonly FeedManager Manager = new(Feed);

    /// Velopack's manager, with the folder it downloads packages into.
    sealed class FeedManager(string feed) : UpdateManager(feed)
    {
        public string? PackagesDir => Locator.PackagesDir;
    }

    /// The downloaded package that passed `Publisher.Signed` in this session.
    /// Only that package is announced or installed.
    static string? verified;

    /// Whether this copy was installed by Flockbot's installer. A copy run from
    /// anywhere else can't update, and assistants shouldn't point at it.
    public static bool IsInstalled => Manager.IsInstalled;

    /// This copy's version: the installed release's, or for a copy run from
    /// a build folder, the version build.sh stamped on it.
    public static string Version =>
        Manager.CurrentVersion?.ToString()
        ?? typeof(Updates).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()
            ?.InformationalVersion.Split('+')[0]
        ?? "unknown";

    /// The version waiting to install when the window closes, if any.
    public static string? Ready =>
        Manager.UpdatePendingRestart is { } update && update.FileName == verified
            ? update.Version.ToString()
            : null;

    /// Downloads a newer version, if there is one. Failures wait for the next
    /// launch: an update is never worth an error message.
    public static async Task Download()
    {
        if (!IsInstalled) return;
        try
        {
            var update = await Manager.CheckForUpdatesAsync();
            if (update != null) await Manager.DownloadUpdatesAsync(update);
            // A package from an earlier launch is checked again too.
            if (Manager.UpdatePendingRestart is { } pending)
                await Task.Run(() => Check(pending));
        }
        catch (Exception error)
        {
            Debug.WriteLine($"Update check failed: {error.Message}");
        }
    }

    /// Keeps a package signed by this copy's publisher and deletes any other,
    /// so the next launch downloads it again rather than installing it.
    static void Check(VelopackAsset pending)
    {
        if (Manager.PackagesDir is not { } folder) return;
        var package = Path.Combine(folder, pending.FileName);
        if (Publisher.Signed(package))
        {
            verified = pending.FileName;
            return;
        }
        Debug.WriteLine($"Update {pending.Version} isn't signed by this copy's publisher.");
        File.Delete(package);
    }

    /// Hands a downloaded update to Velopack's updater, which installs it once
    /// this app has exited. The window stays closed afterwards.
    public static void InstallOnExit()
    {
        if (Manager.UpdatePendingRestart is not { } update || update.FileName != verified) return;
        try
        {
            Manager.WaitExitThenApplyUpdates(update, silent: true, restart: false);
        }
        catch (Exception error)
        {
            Debug.WriteLine($"Update install failed: {error.Message}");
        }
    }
}
