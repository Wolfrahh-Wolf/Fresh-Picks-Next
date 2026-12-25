# Stack: C++ Backend Services

Toolchain, hardening, concurrency, and CMake gates for C++20/23 services (pinned standard and project style win).

## Rules & Traps

- **Standard & deps:** read standard from `CMakeLists.txt` / presets / CI matrix — never raise it as a side effect. `std::expected`, `std::print`, `std::flat_map` require C++23; avoid C++26 features without explicit compiler support. Pin dependencies via vcpkg baseline, Conan lockfile, or exact tag/commit in `FetchContent`. Cite C++ Core Guidelines IDs in review (`R.11`, `C.21`, `CP.20`, `ES.20`).
- **Hardening flags:** debug/test builds enable `-D_GLIBCXX_ASSERTIONS` (or libc++ hardening); release builds add `-fstack-protector-strong -D_FORTIFY_SOURCE=3 -fPIE` (confirm flag support per compiler). Build warnings on an `INTERFACE` library for first-party targets only: `-Wall -Wextra -Wpedantic -Wconversion -Wshadow` (MSVC `/W4 /permissive-`).
- **Ownership & lifetime deltas:** no naked `new`/`delete`/`malloc`/`free` (`R.11`); wrap C handles in `unique_ptr` with custom deleter; `noexcept` move ops (else `vector` reallocation copies). Zero C-style casts, VLAs, `alloca`, `sprintf`, `strcpy`.
- **Concurrency & signals:** use `std::jthread` + `std::stop_token` (no `detach()`, `CP.26`); condition variables always wait with predicate (`CP.42`); never discard `std::async` futures (destructor blocks). Catch exceptions at thread/`noexcept`/C-ABI boundaries (`std::terminate`). Signal handlers may only set `std::atomic<bool>`/`sig_atomic_t` or write to a pipe (prefer `asio::signal_set` or dedicated signal thread).
- **CMake:** target-based only (`target_link_libraries`, `target_compile_features`, `CMAKE_CXX_EXTENSIONS OFF`); never global `include_directories`/`CMAKE_CXX_FLAGS`. List sources explicitly (no `file(GLOB)` for prod targets); export `compile_commands.json`; commit `CMakePresets.json`; run via `enable_testing()` + `ctest`.
- **Error policy:** exceptions for rare non-local failures, `std::optional`/`std::expected`/error codes for expected local failures; mark error types `[[nodiscard]]`. Bound inter-stage queues and set connect + total deadlines on every RPC/socket.

## Checks

- [ ] Builds clean at pinned standard with strict warnings and zero new warnings.
- [ ] ASan+UBSan (`-fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=undefined`) passes for ownership/buffer/arithmetic changes; TSan (`-fsanitize=thread`) passes for threading changes.
- [ ] No naked `new`/`delete`, detached threads, unbounded queues, or I/O without deadlines; signal handling is async-signal-safe.
- [ ] `clang-tidy` / `clang-format` run on touched files.
