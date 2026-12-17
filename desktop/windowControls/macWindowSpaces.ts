import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { SavedMacSpace } from '../windowPreferences/windowPreferences'

/**
 * Tiny macOS helper that reads and sets a window's Mission Control desktop
 * (Space) via SkyLight's managed-space APIs. Only touches user desktop Spaces
 * (type 0), never fullscreen Spaces, and degrades silently if unavailable.
 */
const helperSource = String.raw`
#include <CoreFoundation/CoreFoundation.h>
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef int32_t (*MainConnectionFn)(void);
typedef CFArrayRef (*CopySpacesForWindowsFn)(int32_t, int32_t, CFArrayRef);
typedef CFArrayRef (*CopyManagedDisplaySpacesFn)(int32_t);
typedef void (*MoveWindowsToManagedSpaceFn)(int32_t, CFArrayRef, uint64_t);

static void *resolve_sym(void *handle, const char *primary, const char *fallback) {
  void *sym = dlsym(handle, primary);
  return sym ? sym : dlsym(handle, fallback);
}

static int cf_to_u64(CFTypeRef value, uint64_t *out) {
  if (!value || CFGetTypeID(value) != CFNumberGetTypeID()) return 0;
  int64_t signed_val = 0;
  if (!CFNumberGetValue((CFNumberRef)value, kCFNumberSInt64Type, &signed_val)) return 0;
  if (signed_val <= 0) return 0;
  *out = (uint64_t)signed_val;
  return 1;
}

static int cf_to_i64(CFTypeRef value, int64_t *out) {
  if (!value || CFGetTypeID(value) != CFNumberGetTypeID()) return 0;
  return CFNumberGetValue((CFNumberRef)value, kCFNumberSInt64Type, out) ? 1 : 0;
}

static int cf_to_cstr(CFTypeRef value, char *buf, size_t size) {
  if (!value || CFGetTypeID(value) != CFStringGetTypeID()) return 0;
  return CFStringGetCString((CFStringRef)value, buf, (CFIndex)size, kCFStringEncodingUTF8) ? 1 : 0;
}

static CFArrayRef single_window_array(uint32_t window_id) {
  int64_t wid = (int64_t)window_id;
  CFNumberRef num = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt64Type, &wid);
  CFArrayRef arr = CFArrayCreate(kCFAllocatorDefault, (const void **)&num, 1, &kCFTypeArrayCallBacks);
  CFRelease(num);
  return arr;
}

static int array_contains_u64(CFArrayRef arr, uint64_t target) {
  if (!arr) return 0;
  CFIndex count = CFArrayGetCount(arr);
  for (CFIndex i = 0; i < count; i++) {
    uint64_t val = 0;
    if (cf_to_u64(CFArrayGetValueAtIndex(arr, i), &val) && val == target) return 1;
  }
  return 0;
}

static void print_escaped_json_string(const char *str) {
  putchar('"');
  for (const unsigned char *p = (const unsigned char *)str; *p; p++) {
    if (*p == '"' || *p == '\\') {
      putchar('\\');
      putchar(*p);
    } else if (*p >= 0x20) {
      putchar(*p);
    }
  }
  putchar('"');
}

int main(int argc, char **argv) {
  if (argc < 3) return 64;
  const char *cmd = argv[1];
  unsigned long parsed_wid = strtoul(argv[2], NULL, 10);
  if (parsed_wid == 0 || parsed_wid > UINT32_MAX) return 64;
  uint32_t window_id = (uint32_t)parsed_wid;

  void *skylight = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_NOW);
  if (!skylight) return 0;

  MainConnectionFn main_conn = (MainConnectionFn)resolve_sym(skylight, "SLSMainConnectionID", "CGSMainConnectionID");
  CopySpacesForWindowsFn copy_win_spaces = (CopySpacesForWindowsFn)resolve_sym(skylight, "SLSCopySpacesForWindows", "CGSCopySpacesForWindows");
  CopyManagedDisplaySpacesFn copy_display_spaces = (CopyManagedDisplaySpacesFn)resolve_sym(skylight, "SLSCopyManagedDisplaySpaces", "CGSCopyManagedDisplaySpaces");
  MoveWindowsToManagedSpaceFn move_win = (MoveWindowsToManagedSpaceFn)resolve_sym(skylight, "SLSMoveWindowsToManagedSpace", "CGSMoveWindowsToManagedSpace");
  if (!main_conn || !copy_win_spaces || !copy_display_spaces) return 0;

  int32_t cid = main_conn();
  CFArrayRef win_arr = single_window_array(window_id);
  CFArrayRef win_spaces = copy_win_spaces(cid, 0x7, win_arr);
  CFArrayRef displays = copy_display_spaces(cid);

  if (strcmp(cmd, "get") == 0) {
    if (displays && win_spaces) {
      CFIndex dcount = CFArrayGetCount(displays);
      for (CFIndex d = 0; d < dcount; d++) {
        CFDictionaryRef display = (CFDictionaryRef)CFArrayGetValueAtIndex(displays, d);
        if (!display || CFGetTypeID(display) != CFDictionaryGetTypeID()) continue;
        CFArrayRef spaces = (CFArrayRef)CFDictionaryGetValue(display, CFSTR("Spaces"));
        if (!spaces || CFGetTypeID(spaces) != CFArrayGetTypeID()) continue;
        CFIndex scount = CFArrayGetCount(spaces);
        for (CFIndex s = 0; s < scount; s++) {
          CFDictionaryRef space = (CFDictionaryRef)CFArrayGetValueAtIndex(spaces, s);
          if (!space || CFGetTypeID(space) != CFDictionaryGetTypeID()) continue;
          int64_t stype = -1;
          uint64_t sid = 0;
          char uuid[128] = {0};
          if (!cf_to_i64(CFDictionaryGetValue(space, CFSTR("type")), &stype) || stype != 0) continue;
          if (!cf_to_u64(CFDictionaryGetValue(space, CFSTR("id64")), &sid)) continue;
          if (!array_contains_u64(win_spaces, sid)) continue;
          if (!cf_to_cstr(CFDictionaryGetValue(space, CFSTR("uuid")), uuid, sizeof(uuid)) || !uuid[0]) continue;
          printf("{\"uuid\":");
          print_escaped_json_string(uuid);
          printf(",\"id\":%llu}\n", (unsigned long long)sid);
          if (displays) CFRelease(displays);
          if (win_spaces) CFRelease(win_spaces);
          CFRelease(win_arr);
          return 0;
        }
      }
    }
  } else if (strcmp(cmd, "move") == 0 && argc >= 4 && move_win) {
    const char *target_uuid = argv[3];
    uint64_t fallback_id = argc >= 5 ? (uint64_t)strtoull(argv[4], NULL, 10) : 0;
    uint64_t matched_uuid_id = 0;
    uint64_t matched_fallback_id = 0;
    if (displays) {
      CFIndex dcount = CFArrayGetCount(displays);
      for (CFIndex d = 0; d < dcount; d++) {
        CFDictionaryRef display = (CFDictionaryRef)CFArrayGetValueAtIndex(displays, d);
        if (!display || CFGetTypeID(display) != CFDictionaryGetTypeID()) continue;
        CFArrayRef spaces = (CFArrayRef)CFDictionaryGetValue(display, CFSTR("Spaces"));
        if (!spaces || CFGetTypeID(spaces) != CFArrayGetTypeID()) continue;
        CFIndex scount = CFArrayGetCount(spaces);
        for (CFIndex s = 0; s < scount; s++) {
          CFDictionaryRef space = (CFDictionaryRef)CFArrayGetValueAtIndex(spaces, s);
          if (!space || CFGetTypeID(space) != CFDictionaryGetTypeID()) continue;
          int64_t stype = -1;
          uint64_t sid = 0;
          char uuid[128] = {0};
          if (!cf_to_i64(CFDictionaryGetValue(space, CFSTR("type")), &stype) || stype != 0) continue;
          if (!cf_to_u64(CFDictionaryGetValue(space, CFSTR("id64")), &sid)) continue;
          if (cf_to_cstr(CFDictionaryGetValue(space, CFSTR("uuid")), uuid, sizeof(uuid)) && strcmp(uuid, target_uuid) == 0) {
            matched_uuid_id = sid;
            break;
          }
          if (fallback_id > 0 && sid == fallback_id) {
            matched_fallback_id = sid;
          }
        }
        if (matched_uuid_id > 0) break;
      }
    }
    uint64_t target_id = matched_uuid_id > 0 ? matched_uuid_id : matched_fallback_id;
    if (target_id > 0 && !array_contains_u64(win_spaces, target_id)) {
      move_win(cid, win_arr, target_id);
      printf("{\"moved\":true,\"id\":%llu}\n", (unsigned long long)target_id);
    } else {
      printf("{\"moved\":false}\n");
    }
  }

  if (displays) CFRelease(displays);
  if (win_spaces) CFRelease(win_spaces);
  CFRelease(win_arr);
  return 0;
}
`

let cachedHelperPath: string | null | undefined

/** Extracts the macOS CGWindowID from Electron's `BrowserWindow.getMediaSourceId()`. */
export function windowNumberFromMediaSourceId(props: { mediaSourceId: string }): {
  windowId: number | null
} {
  const match = props.mediaSourceId.match(/^window:(\d+):/)
  if (!match) return { windowId: null }
  const parsed = Number(match[1])
  if (!Number.isInteger(parsed) || parsed <= 0) return { windowId: null }
  return { windowId: parsed }
}

/**
 * Compiles the macOS Space helper binary once per source hash into
 * `cacheDirectory`. Returns null off macOS or if Xcode Command Line Tools are
 * unavailable.
 */
export function prepareMacSpaceHelper(props: { cacheDirectory: string }): {
  helper: string | null
} {
  if (process.platform !== 'darwin') return { helper: null }
  if (cachedHelperPath !== undefined) return { helper: cachedHelperPath }
  const hash = createHash('sha256').update(helperSource).digest('hex').slice(0, 12)
  const helper = path.join(props.cacheDirectory, `agent-center-mac-spaces-${hash}`)
  if (existsSync(helper)) {
    cachedHelperPath = helper
    return { helper }
  }
  const source = `${helper}.${process.pid}.c`
  const output = `${helper}.${process.pid}.tmp`
  try {
    mkdirSync(props.cacheDirectory, { recursive: true })
    writeFileSync(source, helperSource)
    execFileSync(
      '/usr/bin/xcrun',
      ['clang', '-O2', '-framework', 'CoreFoundation', '-o', output, source],
      { stdio: 'pipe' },
    )
    renameSync(output, helper)
    cachedHelperPath = helper
    return { helper }
  } catch {
    rmSync(output, { force: true })
    cachedHelperPath = null
    return { helper: null }
  } finally {
    rmSync(source, { force: true })
  }
}

function runHelper(props: {
  helper: string
  args: string[]
}): Promise<{ stdout: string }> {
  return new Promise((resolve) => {
    execFile(props.helper, props.args, { timeout: 1500 }, (error, stdout) => {
      if (error) {
        resolve({ stdout: '' })
        return
      }
      resolve({ stdout: stdout.trim() })
    })
  })
}

/** Reads the macOS Mission Control desktop (Space) that a window currently lives on. */
export async function readWindowMacSpace(props: {
  windowId: number
  cacheDirectory: string
}): Promise<{ macSpace: SavedMacSpace | null }> {
  const { helper } = prepareMacSpaceHelper({ cacheDirectory: props.cacheDirectory })
  if (!helper) return { macSpace: null }
  const { stdout } = await runHelper({
    helper,
    args: ['get', String(props.windowId)],
  })
  if (!stdout) return { macSpace: null }
  try {
    const parsed = JSON.parse(stdout) as { uuid?: unknown; id?: unknown }
    if (typeof parsed.uuid !== 'string' || !parsed.uuid.trim()) {
      return { macSpace: null }
    }
    const id =
      typeof parsed.id === 'number' && Number.isInteger(parsed.id) && parsed.id > 0
        ? parsed.id
        : undefined
    return {
      macSpace: {
        uuid: parsed.uuid.trim(),
        ...(id !== undefined ? { id } : {}),
      },
    }
  } catch {
    return { macSpace: null }
  }
}

/** Moves a window to its saved macOS desktop (Space) if that Space still exists. */
export async function moveWindowToMacSpace(props: {
  windowId: number
  macSpace: SavedMacSpace
  cacheDirectory: string
}): Promise<{ moved: boolean }> {
  const { helper } = prepareMacSpaceHelper({ cacheDirectory: props.cacheDirectory })
  if (!helper) return { moved: false }
  const args = ['move', String(props.windowId), props.macSpace.uuid]
  if (props.macSpace.id !== undefined) args.push(String(props.macSpace.id))
  const { stdout } = await runHelper({ helper, args })
  if (!stdout) return { moved: false }
  try {
    const parsed = JSON.parse(stdout) as { moved?: unknown }
    return { moved: parsed.moved === true }
  } catch {
    return { moved: false }
  }
}
