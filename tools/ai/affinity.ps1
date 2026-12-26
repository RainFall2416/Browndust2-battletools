# Only called for a resident solver pool. Restrict named workers, never the process.
param([int]$Controller, [ValidateSet('auto','cache','background')][string]$Mode)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class SolverCpu {
    [DllImport("kernel32.dll")] static extern bool GetLogicalProcessorInformation(IntPtr buffer, ref int bytes);
    [DllImport("kernel32.dll")] static extern IntPtr OpenThread(int rights,bool inherit,int id);
    [DllImport("kernel32.dll")] static extern int GetThreadDescription(IntPtr thread,out IntPtr text);
    [DllImport("kernel32.dll")] static extern int GetProcessIdOfThread(IntPtr thread);
    [DllImport("kernel32.dll")] static extern IntPtr SetThreadAffinityMask(IntPtr thread,IntPtr mask);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr text);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    public static Dictionary<long,int> Caches() {
        var result=new Dictionary<long,int>();
        int bytes=0;
        GetLogicalProcessorInformation(IntPtr.Zero,ref bytes);
        if(IntPtr.Size!=8 || bytes<32 || bytes%32!=0)return result;
        IntPtr buffer=Marshal.AllocHGlobal(bytes);
        try {
            if(!GetLogicalProcessorInformation(buffer,ref bytes))return result;
            for(int offset=0;offset<bytes;offset+=32) {
                if(Marshal.ReadInt32(buffer,offset+8)==2 && Marshal.ReadByte(buffer,offset+16)==3)
                    result[Marshal.ReadInt64(buffer,offset)]=Marshal.ReadInt32(buffer,offset+20);
            }
        } finally { Marshal.FreeHGlobal(buffer); }
        return result;
    }
    public static bool Bind(int process,int id,long mask) {
        IntPtr h=OpenThread(0x860,false,id), text=IntPtr.Zero;
        if(h==IntPtr.Zero)return false;
        try {
            if(GetProcessIdOfThread(h)!=process || GetThreadDescription(h,out text)<0 ||
                Marshal.PtrToStringUni(text)!="KazranSim")return false;
            return SetThreadAffinityMask(h,new IntPtr(mask))!=IntPtr.Zero;
        } finally {
            if(text!=IntPtr.Zero)LocalFree(text);
            CloseHandle(h);
        }
    }
}
"@
$p=Get-Process -Id $Controller
$caches=@([SolverCpu]::Caches().GetEnumerator() | Sort-Object Value)
if ($caches.Count -ne 2 -or $caches[0].Value -eq $caches[1].Value) { return }
$choice=if ($Mode -eq 'background') {$caches[0]} else {$caches[1]}
$mask=$choice.Key -band $p.ProcessorAffinity.ToInt64()
if ($mask -le 0) { return }
$count=0
foreach ($thread in $p.Threads) {
    if ([SolverCpu]::Bind($Controller,$thread.Id,$mask)) { $count++ }
}
@{bound=$count;mask=$mask;l3MiB=($choice.Value/1MB)} | ConvertTo-Json -Compress
