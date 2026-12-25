/* One browser, one graphics card. A thin layer between libEGL (libglvnd) and NVIDIA's driver: it passes everything on, but only ever shows card number SOMA_CARD (0, 1, ...).
   Needs no rights and no header files. gcc -shared -fPIC -O2 -o onecard.so onecard.c -ldl     Used with __EGL_VENDOR_LIBRARY_FILENAMES=<json that names onecard.so>
   The order of the four functions at the start of the table is fixed by libglvnd (include/glvnd/libeglabi.h, __EGLapiImports). */
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef void *(*Display)(unsigned platform, void *native, const intptr_t *attribs);
typedef void *(*Address)(const char *name);
typedef unsigned (*Devices)(int max, void **out, int *n);
typedef unsigned (*Main)(uint32_t version, const void *exports, void *vendor, void **imports);
static Display display; static Address address; static Devices devices;
static void *mine(void) {
  void *d[64]; int n = 0; const char *s = getenv("SOMA_CARD"); int k = s ? atoi(s) : 0;
  if (!devices || !devices(64, d, &n) || k < 0 || k >= n) { fprintf(stderr, "onecard: card %d of %d is not there\n", k, n); return NULL; }
  return d[k];
}
static unsigned only(int max, void **out, int *n) { void *d = mine(); if (!d || !n) return 0; if (out && max > 0) out[0] = d; *n = 1; return 1; }
static void *open_display(unsigned platform, void *native, const intptr_t *attribs) {
  if (!native && platform != 0x313F) { void *d = mine(); return d ? display(0x313F, d, NULL) : NULL; }      /* 0x313F: EGL_PLATFORM_DEVICE_EXT. "Any display" becomes "this card" */
  return display(platform, native, attribs);
}
static void *find(const char *name) { return !strcmp(name, "eglQueryDevicesEXT") ? (void *)only : address(name); }
__attribute__((visibility("default"))) unsigned __egl_Main(uint32_t version, const void *exports, void *vendor, void **imports) {
  const char *lib = getenv("SOMA_EGL"); void *h = dlopen(lib ? lib : "libEGL_nvidia.so.0", RTLD_NOW | RTLD_LOCAL); Main m = h ? (Main)dlsym(h, "__egl_Main") : NULL;
  if (!m || !m(version, exports, vendor, imports)) { fprintf(stderr, "onecard: %s\n", h ? "the driver said no" : dlerror()); return 0; }
  display = (Display)imports[0]; address = (Address)imports[3]; devices = (Devices)address("eglQueryDevicesEXT");
  imports[0] = (void *)open_display; imports[3] = (void *)find; return 1;
}
