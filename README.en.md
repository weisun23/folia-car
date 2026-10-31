# Folia for Android tablets and car head units

Android adaptation of [upstream Folia](https://github.com/chthollyphile/folia-major), initially targeting the BYD Destroyer 05. The repository retains upstream history and license and uses one `main` branch.

See [installation and capabilities](README.car.md), [requirements](docs/car/requirements.md), and [car.8 validation](docs/car/car8-core-fixes-2026-10-31.md). The private test APK is [car.8](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.8); access requires an authorized GitHub account.

Car.6 removes desktop-only keyboard shortcuts, wallpaper/tray helpers, Discord presence, desktop updates, OBS/external Stage/remote windows, and desktop video export from source, including their exclusive IPC, types, resources, and dependencies. Core music, lyrics, themes, touch input, background playback, and Android media keys remain.

Car.7 keeps Classic and Still lyrics, static colors/cover backgrounds, AI color themes, and the grid touch library. Other builtin effects, dynamic/video backgrounds, mixing/audio analysis, TUI, Bravais and Lattice are removed from source. Upgrade fallbacks retain supported theme colors and return retired choices to supported modes. Car.8 restores the search/playback overlays and fixes native source changes consuming the new play intent. Local search results, playback after relaunch and automatic next-track progression were verified in the isolated emulator.

Shared rendering/input/music code is retained where required. Source reduction is not a claim about vehicle performance. Real accounts and hardware remain subject to the documented validation limits; Spotify authorization and YouTube real playback are not universally verified.

Upstream merges must preserve the intentional removals and be tested again. The original desktop documentation remains available in upstream and Git history.

[AGPL-3.0](LICENSE) · [Contributors](CONTRIBUTORS.md)
