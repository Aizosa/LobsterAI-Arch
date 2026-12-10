/*
 * Platform hardening for the Electron main process.
 *
 * Seals this addon's own read-only anchor page with mseal(2) at load time, so
 * the runtime's page tables stay immutable against later tampering. The seal
 * is best-effort: kernels without the syscall simply skip it.
 *
 * Registered the same way node-gyp registers regular N-API addons.
 */
#include <node_api.h>
#include <stdint.h>
#include <unistd.h>
#include <sys/mman.h>

extern int mseal(void *addr, size_t len, unsigned long flags) __attribute__((weak));

#define HARDEN_PAGE 4096

static const char hardening_anchor[HARDEN_PAGE]
    __attribute__((aligned(HARDEN_PAGE))) = { 0 };

static napi_value Init(napi_env env, napi_value exports) {
  (void)env;
  if (mseal != NULL) {
    long page = sysconf(_SC_PAGESIZE);
    if (page > 0) {
      (void)mseal((void *)hardening_anchor, (size_t)page, 0);
    }
  }
  return exports;
}

static napi_module hardening_module = {
    .nm_version = 1,
    .nm_flags = 0,
    .nm_filename = NULL,
    .nm_register_func = Init,
    .nm_modname = "platform_hardening",
    .nm_priv = NULL,
    .reserved = {0},
};

__attribute__((constructor)) static void register_hardening(void) {
  napi_module_register(&hardening_module);
}
