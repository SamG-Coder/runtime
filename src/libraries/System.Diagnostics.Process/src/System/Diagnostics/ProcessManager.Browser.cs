// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

using System.Collections.Generic;
using System.IO;
using System.Reflection;

namespace System.Diagnostics
{
    // The browser runs one process, the app, and cannot see or start others. Process.GetCurrentProcess() works and
    // knows its id and name (what apps and libraries commonly read, such as a "running in the designer?" check of
    // ProcessName); anything about another process, or a list of processes, is not supported.
    internal static partial class ProcessManager
    {
#pragma warning disable IDE0060
        /// <summary>Gets the IDs of all processes on the current machine: only the current one is visible.</summary>
        public static int[] GetProcessIds() => [Environment.ProcessId];

        /// <summary>Gets process infos for each process on the local machine: only the current one is visible.</summary>
        public static void GetProcessInfos(ref ArrayBuilder<ProcessInfo> builder, string? processNameFilter)
        {
            ProcessInfo current = CreateProcessInfo(Environment.ProcessId);
            if (processNameFilter is null || string.Equals(processNameFilter, current.ProcessName, StringComparison.OrdinalIgnoreCase))
                builder.Add(current);
        }

        /// <summary>Gets an array of module infos for the specified process.</summary>
        internal static ProcessModuleCollection GetModules(int processId) => new ProcessModuleCollection(0);

        internal static string? GetProcessName(int processId, string machineName, bool isRemoteMachine, ref ProcessInfo? processInfo)
        {
            if (isRemoteMachine)
                throw new PlatformNotSupportedException(SR.RemoteMachinesNotSupported);
            processInfo ??= CreateProcessInfo(processId);
            return processInfo.ProcessName;
        }

        private static ProcessInfo CreateProcessInfo(int pid)
        {
            if (pid != Environment.ProcessId)
                throw new PlatformNotSupportedException();
            // On Windows a process's name is its executable's file name without the extension, which for a .NET
            // app is its entry assembly's name; the browser has no executable, so the entry assembly names it.
            string name = Path.GetFileNameWithoutExtension(Environment.ProcessPath) is { Length: > 0 } fromPath
                ? fromPath
                : Assembly.GetEntryAssembly()?.GetName().Name ?? string.Empty;
            return new ProcessInfo { ProcessId = pid, ProcessName = name };
        }
#pragma warning restore IDE0060
    }
}
