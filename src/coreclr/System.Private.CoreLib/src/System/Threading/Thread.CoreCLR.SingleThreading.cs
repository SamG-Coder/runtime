// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

using System.Diagnostics;
using System.Runtime.CompilerServices;

namespace System.Threading
{
    public sealed partial class Thread
    {
        // Spinning cannot make progress with only one thread.
        internal static int GetOptimalMaxSpinWaitsPerSpinIteration() => 0;

        // Finalizers execute on the current thread without marking it as a dedicated finalizer thread.
        internal static bool CurrentThreadIsFinalizerThread() => false;

        private static int s_nextManagedThreadId = 1;
        private bool _isBackground;
        private bool _isPendingInterrupt;

        // The managed object for the only thread. Set by the runtime during startup.
        private static Thread? s_currentThread;

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static Thread InitializeCurrentThread()
        {
            Thread? thread = s_currentThread;
            Debug.Assert(thread is not null);
            return t_currentThread = thread;
        }

        // Matches the OS thread ID that the native runtime reports for the only thread.
        internal static ulong CurrentOSThreadId => 1;

        // There are no other threads to yield to.
        public static bool Yield() => false;

        private void Initialize()
        {
            _priority = (int)ThreadPriority.Normal;
            if (s_nextManagedThreadId == int.MaxValue)
            {
                throw new OutOfMemoryException();
            }

            _managedThreadId = ++s_nextManagedThreadId;
        }

        private bool GetIsBackgroundCore()
        {
            return _isBackground;
        }

        private void SetIsBackgroundCore(bool value)
        {
            _isBackground = value;
        }

        private void SetPriorityCore(ThreadPriority value)
        {
            _priority = (int)value;
        }

        /// <summary>Returns true if the thread is a threadpool thread.</summary>
        /// <remarks>There are no thread pool threads when multithreading is not supported.</remarks>
        public bool IsThreadPoolThread => false;

        // Finalizers run on the only thread, so it must not be reconfigured as a finalizer thread.
        internal void ResetFinalizerThread()
        {
        }

        private ThreadState GetThreadStateCore()
        {
            if (_DONT_USE_InternalThread != IntPtr.Zero)
            {
                ThreadState state = (ThreadState)GetThreadState(GetNativeHandle());
                GC.KeepAlive(this);
                return state;
            }

            return ThreadState.Unstarted | (_isBackground ? ThreadState.Background : (ThreadState)0);
        }

        // Win32Web: the apartment the entry point declares. There is no COM here, but the only thread is the
        // one that runs Main and pumps its messages, which is what [STAThread] promises; code that picks a
        // thread by apartment (Microsoft.Win32.SystemEvents creates its window on an STA caller and would
        // otherwise start a thread, which this runtime cannot) then behaves as on Windows. No attribute:
        // Unknown, as before. Every thread object here is the main thread.
        private static ApartmentState? s_entryPointApartment;

        public ApartmentState GetApartmentState() => s_entryPointApartment ??= EntryPointApartment();

        private static ApartmentState EntryPointApartment()
        {
            System.Reflection.MethodInfo? main = System.Reflection.Assembly.GetEntryAssembly()?.EntryPoint;
            if (main is null) return ApartmentState.Unknown;
            if (main.IsDefined(typeof(STAThreadAttribute), inherit: false)) return ApartmentState.STA;
            if (main.IsDefined(typeof(MTAThreadAttribute), inherit: false)) return ApartmentState.MTA;
            return ApartmentState.Unknown;
        }

        private static bool SetApartmentStateUnchecked(ApartmentState state, bool throwOnError)
        {
            // The thread has started, so its apartment can only be confirmed, as on Windows.
            ApartmentState current = s_entryPointApartment ??= EntryPointApartment();
            if (state == current) return true;
            if (current != ApartmentState.Unknown)
            {
                if (throwOnError)
                    throw new InvalidOperationException(SR.Format(SR.Thread_ApartmentState_ChangeFailed, current));
                return false;
            }
            if (state != ApartmentState.Unknown)
            {
                if (throwOnError)
                {
                    throw new PlatformNotSupportedException(SR.PlatformNotSupported_ComInterop);
                }

                return false;
            }

            return true;
        }

        internal const bool ReentrantWaitsEnabled = false;

        public void DisableComObjectEagerCleanup() { }

        /// <summary>
        /// Interrupts a thread that is inside a Wait(), Sleep() or Join().  If that
        /// thread is not currently blocked in that manner, it will be interrupted
        /// when it next begins to block.
        /// </summary>
        public void Interrupt() => _isPendingInterrupt = true;

        internal void ThrowIfPendingInterrupt()
        {
            if (_isPendingInterrupt)
            {
                _isPendingInterrupt = false;
                throw new ThreadInterruptedException();
            }
        }

        /// <summary>
        /// Wait for a length of time proportional to 'iterations'. Spinning cannot make
        /// progress with only one thread, so this returns immediately.
        /// </summary>
        public static void SpinWait(int iterations)
        {
        }
    }
}
