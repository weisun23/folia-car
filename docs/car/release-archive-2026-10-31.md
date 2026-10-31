# 旧版本归档与 Release 清理

2026-10-31 按用户确认，先归档并核验 car.2～car.7 的6个发行页、12个附件，再删除这6个 GitHub Release 及附件。每份文件的大小与 SHA256 均与 GitHub digest 一致；删除前后6个 Git 标签 SHA 相同，未删除标签或提交历史。car.8 保留为本轮界面改动前的对照包。

本地目录：`release/archive/pre-car9/`。每个版本包含原发行元数据 `release.json`、APK 与 SHA256 文件，根目录 `manifest.json` 记录标签、附件校验和远程删除确认；大文件和原始元数据不提交到 Git。原 release 目录中的已有安装包亦未删除。

car.9 发布后，远程发行页保留 car.8 对照包和 car.9 新测试包；旧六个 Git 标签继续保留，新包及校验见 [car.9 记录](car9-operation-2026-10-31.md)。

| 标签 | APK 字节 | APK SHA256 | 保留的 Git 标签 SHA |
| --- | ---: | --- | --- |
| v0.7.23-car.2 | 19,696,942 | `19058883d6238d621f6d129847d9eec88dcf3e176ed982b0363b6e17cf1fee6d` | `f80e3cb30efdc86a6e24a9f73e3df60e2db04ace` |
| v0.7.23-car.3 | 20,845,771 | `4402973cfbf88042d04a32cdfa3c7462ef9a4c6f69d82a0e0106275f3e3b0afc` | `ff4efd05edbb750e54b6014ecfe8309164ac4fca` |
| v0.7.23-car.4 | 23,243,633 | `070632806382d4a1c0a445fb66e94a33dc74fff327a0b9f775a5be704e58ec3c` | `4e941f7650e285eaf6dbc76ba0b3559e3ede14ad` |
| v0.7.23-car.5 | 23,256,697 | `ee13a21a0d151a18a189ec207626bcd2a1753423540adf56bebe440ed05a50bd` | `302b8a353103dce9e096ec50b9f2ea314d5510d8` |
| v0.7.23-car.6 | 22,872,872 | `817b18d74c60e6a51f9faf9d3e4cc4d26a88ed10f832f21ae793febc0199166a` | `c00bf4b401ca25acbf6227784f22476b6ff98177` |
| v0.7.23-car.7 | 16,351,145 | `4e5d71cf6bf68c4408e6b5f4705fcac4680d6ad1ead733ff396dd587425ba7e8` | `8dccea70df6bb86a9809ae727a00867f936cbc7b` |

历史文档保留当时发布记录，旧 Release 下载链接不再提供附件；仍可通过保留的同名标签追溯源码。归档包用于诊断与版本对照，不等于能够直接降级安装或保证用户数据库可回退。清理远程附件不影响已安装软件，也不作为车机性能优化证据。
