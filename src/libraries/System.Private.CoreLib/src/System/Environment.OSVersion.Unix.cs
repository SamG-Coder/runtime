// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

namespace System
{
    public static partial class Environment
    {
#if TARGET_BROWSER
        // Win32Web: a page that runs Win32 code against the JS Win32 hosts sets WIN32WEB_WINDOWS_VERSION (for example
        // "10.0.26300"), and the app then sees the Windows it emulates, as Windows libraries expect (DevExpress picks its
        // controls' Windows 10+ look from Environment.OSVersion). Without it the browser reports as before.
        private static OperatingSystem GetOSVersion()
        {
            string? windows = GetEnvironmentVariable("WIN32WEB_WINDOWS_VERSION");
            return windows != null && Version.TryParse(windows, out Version? version)
                ? new OperatingSystem(PlatformID.Win32NT, new Version(version.Major, version.Minor, Math.Max(0, version.Build), Math.Max(0, version.Revision)))
                : GetOperatingSystem(Interop.Sys.GetUnixRelease());
        }
#else
        private static OperatingSystem GetOSVersion() => GetOperatingSystem(Interop.Sys.GetUnixRelease());
#endif

        // Tests exercise this method for corner cases via private reflection
        private static OperatingSystem GetOperatingSystem(string release)
        {
            int major = 0, minor = 0, build = 0, revision = 0;

            // Parse the uname's utsname.release for the first four numbers found.
            // This isn't perfect, but Version already doesn't map exactly to all possible release
            // formats, e.g. 2.6.19-1.2895.fc6
            if (release != null)
            {
                int i = 0;
                major = FindAndParseNextNumber(release, ref i);
                minor = FindAndParseNextNumber(release, ref i);
                build = FindAndParseNextNumber(release, ref i);
                revision = FindAndParseNextNumber(release, ref i);
            }

            return new OperatingSystem(PlatformID.Unix, new Version(major, minor, build, revision));
        }

        private static int FindAndParseNextNumber(string text, ref int pos)
        {
            // Move to the beginning of the number
            int numberPos = text.AsSpan(pos).IndexOfAnyInRange('0', '9');
            pos = numberPos >= 0 ? pos + numberPos : text.Length;

            // Parse the number;
            int num = 0;
            for (; (uint)pos < (uint)text.Length; pos++)
            {
                char c = text[pos];
                if (!char.IsAsciiDigit(c))
                    break;

                try
                {
                    num = checked((num * 10) + (c - '0'));
                }
                // Integer overflow can occur for example with:
                //     Linux nelknet 4.15.0-24201807041620-generic
                // To form a valid Version, num must be positive.
                catch (OverflowException)
                {
                    return int.MaxValue;
                }
            }

            return num;
        }
    }
}
