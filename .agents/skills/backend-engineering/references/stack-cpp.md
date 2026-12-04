# Stack: C++ Backend Services

Server-side rules for C++ services: ownership, memory safety, concurrency, shutdown, CMake, and sanitizer gates (assumes C++20 baseline, C++23 only where every compiler in CI supports it, CMake 3.25+; the project's pinned standard and style rules win).

## Rules & Decisions

### Standard & toolchain
- Read the standard from `CMakeLists.txt` / presets / CI matrix; never raise it as a side effect of a feature. C++26 features (reflection, contracts, `std::execution`) are unavailable unless the build pins a compiler that implements them `(unverified: ISO publication status)`; flag any use for approval.
- `std::expected`, `std::print`, and `std::flat_map` need C++23; modules (`import std;`) need compiler + generator support: use only if the project already does.
- Use the C++ Core Guidelines as default rulebook; cite rule IDs in review (`R.11`, `C.21`, `CP.20`, `ES.20`). Project rules win unless unsafe.
- Dependencies via the project's manager (vcpkg manifest with a pinned baseline, Conan lockfile, or `find_package`). `FetchContent` must pin an exact tag/commit; adding a dependency needs approval.

### Ownership & lifetime
| Intent | Signature |
|---|---|
| Observe | `const T&` / `T&`, `std::span<const T>`, `std::string_view` |
| Take ownership | `std::unique_ptr<T>` by value (sink) |
| Give ownership | return `std::unique_ptr<T>` or a value |
| Share lifetime (rare) | `std::shared_ptr<T>`, only if the callee extends the lifetime |

- No naked `new`/`delete`/`malloc`/`free` (R.11); `make_unique` by default, `make_shared` only for real sharing. C handles go in `unique_ptr` with a custom deleter or a small RAII type; no `open`/`close` pairs in application code.
- Rule of zero; if you declare any special member, decide all five. Move operations are `noexcept` (otherwise `vector` reallocation copies). Polymorphic bases need a virtual (or protected non-virtual) destructor; mark `override`/`final`.
- A view never extends lifetime: `string_view` from a temporary `std::string` dangles at the end of the statement; lambdas capturing by reference must not outlive the captured locals; vector `push_back`/`erase` invalidates iterators and references.
- Initialize at declaration; no C-style casts or `reinterpret_cast` (use `static_cast`, `std::bit_cast`, `memcpy`). Signed overflow is UB: use unsigned or checked arithmetic and build with `-Wconversion -Wsign-conversion`. No VLAs, `alloca`, `sprintf`, `strcpy`.
- Hardening in debug/test builds: `-D_GLIBCXX_ASSERTIONS` (libstdc++) or libc++ hardening mode; release builds add `-fstack-protector-strong -D_FORTIFY_SOURCE=3 -fPIE` `(verify flag support per compiler)`.

### Service concurrency & shutdown
- Avoid shared mutable state; otherwise one mutex per data set, taken with `std::scoped_lock` (multiple mutexes in one call). Never call unknown code or do I/O while holding a lock.
- Use `std::jthread` + `std::stop_token`; no `detach()` (CP.26). Condition variables always wait with a predicate (CP.42). Default memory order (`seq_cst`) unless profiling plus a written justification. `volatile` is not synchronization.
- Exceptions must not escape a thread function, a `noexcept` function, or a C-ABI callback (`terminate`): catch at the boundary, log, translate. Destructors and `swap` never throw.
- Queues between stages are **bounded**; when full, reject (`503`/`429`) or block with a timeout. Every socket/RPC has connect and total deadlines (gRPC deadlines, Asio timers, curl `CURLOPT_TIMEOUT_MS`).
- Signals: handlers may only set a `std::atomic<bool>` / `sig_atomic_t` or write to a pipe (async-signal-safe). Prefer `asio::signal_set` or a dedicated signal thread; then request stop, fail readiness, drain in-flight work, join threads, close pools, exit.
- Error policy: exceptions for rare, non-local failures; `std::optional`/`std::expected`/error codes for expected local failures; do not mix styles for one failure kind. `[[nodiscard]]` on error-returning types. Use `assert` for internal invariants only; validate external input explicitly.

### CMake
- Target-based only: `add_library`/`add_executable`, `target_link_libraries(... PUBLIC|PRIVATE|INTERFACE ...)`, `target_compile_features(t PUBLIC cxx_std_20)`, `CMAKE_CXX_EXTENSIONS OFF`. No global `include_directories`, `link_libraries`, `add_definitions`, or hand-edited `CMAKE_CXX_FLAGS`.
- Put warnings on an `INTERFACE` library applied to first-party targets only; `-Werror` in CI once the baseline is clean. Export `compile_commands.json`; commit `CMakePresets.json` so local and CI commands match.
- List sources explicitly (no `file(GLOB)` for production targets); build out of source; run tests via `enable_testing()` + `ctest` (test design: `testing-engineering`).

## Patterns & Pitfalls

```cpp
// Bad: leaks on early return/throw, dangling view, detached thread captures a reference
void handle(const char* path) {
  FILE* f = std::fopen(path, "rb");
  char* buf = new char[4096];
  if (std::fread(buf, 1, 4096, f) == 0) return;            // leak buf + f
  std::string_view name = std::string("conn-") + path;      // dangles immediately
  std::thread([&] { log(name); }).detach();                 // use-after-scope
}

// Good: RAII, owning types, jthread with stop token
struct FileCloser { void operator()(std::FILE* f) const noexcept { if (f) std::fclose(f); } };
using FilePtr = std::unique_ptr<std::FILE, FileCloser>;

void handle(const std::string& path, std::stop_token stop) {
  FilePtr f{std::fopen(path.c_str(), "rb")};
  if (!f) throw std::runtime_error("cannot open " + path);
  std::array<char, 4096> buf{};
  const auto n = std::fread(buf.data(), 1, buf.size(), f.get());
  const std::string name = "conn-" + path;                  // owns its text
  if (!stop.stop_requested()) consume(std::span<const char>{buf.data(), n}, name);
}
```

```cmake
# Per-target warnings + opt-in sanitizer build (first-party targets only)
add_library(project_warnings INTERFACE)
target_compile_options(project_warnings INTERFACE
  $<$<CXX_COMPILER_ID:GNU,Clang,AppleClang>:-Wall -Wextra -Wpedantic -Wconversion -Wshadow>
  $<$<CXX_COMPILER_ID:MSVC>:/W4 /permissive->)
option(ENABLE_ASAN_UBSAN "ASan + UBSan" OFF)

add_library(svc_core src/core.cpp)
target_include_directories(svc_core PUBLIC include)
target_compile_features(svc_core PUBLIC cxx_std_20)
target_link_libraries(svc_core PRIVATE project_warnings)
if(ENABLE_ASAN_UBSAN AND CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
  target_compile_options(svc_core PUBLIC -fsanitize=address,undefined -fno-omit-frame-pointer)
  target_link_options(svc_core PUBLIC -fsanitize=address,undefined)
endif()
```

| Pitfall | Effect | Fix |
|---|---|---|
| `cv.wait(lock)` without predicate | Lost/spurious wakeups hang workers | `cv.wait(lock, pred)` |
| `std::async` future discarded | Destructor blocks; hidden serialization | Use the project's executor or an owned `jthread` pool |
| Sharing `std::map`/`string` across threads "for reads" | Data race while a writer mutates | Synchronize or use immutable snapshots (`shared_ptr<const T>`) |
| `static`/global objects across TUs | Init-order bugs | Function-local statics or explicit init in `main` |
| Passing `shared_ptr` everywhere | Cycles, atomic refcount cost | `unique_ptr` + references; `weak_ptr` for back-links |
| Skipping sanitizers on ownership/threading changes | Heap and race bugs ship | Run the sanitizer builds below |

## Checks

- [ ] Builds clean at the pinned standard with `-Wall -Wextra -Wpedantic -Wconversion -Wshadow` (MSVC `/W4 /permissive-`) and no new warnings.
- [ ] ASan+UBSan build (`-fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=undefined`) passes for ownership, buffer, cast, or arithmetic changes; a separate TSan build (`-fsanitize=thread`) passes for threading changes. Suppressions have recorded reasons.
- [ ] No naked `new`/`delete`, detached threads, unbounded queues, or I/O without deadlines; signal handling is async-signal-safe.
- [ ] `clang-tidy` (`cppcoreguidelines-*`, `bugprone-*` as enabled by the project) and `clang-format` run only on touched files. CI wiring: `devops-deployment`.
