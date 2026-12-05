# 浣熊推币机服务端架构设计

单人转盘已接入本地服务端。根目录执行 `make server`，打开 [单人机台](http://127.0.0.1:4174/solo)。Go 提供游戏页面和同源接口，通过专用 Unix 套接字连接常驻的 TypeScript 物理进程，Node.js 22.13 或更新版本提供 SQLite。接口只接受落点、投币、启停自动投币和手动重开。机台用服务端时钟按 60 Hz 推进，客户端通过 SSE 接收已提交的盘面。只有重新开始会换局，重开保留钱包与已得奖票。首次建台发 100 枚，当前没有购币或兑奖接口。

## 单人版碰钉参数与数据

「从头开始」将旧局归档并创建一局 100 枚币、0 张奖票的新机台。两步与操作回执在同一事务提交。普通重开继续沿用余币和奖票。

单人页面通过 `/api/solo/stream?view=2` 订阅画面。每次连接先发完整画面，后续按稳定编号发送发生变化的台面币。浏览器按服务端物理 tick 在已提交的盘面之间插值，并沿实际碰钉位置绘制反弹。断线重连和换局都会重新对齐盘面。

[钉盘配置](solo/pins.json) 位于服务端。顶排为第 0 排，最左为第 0 列。例如在 `pins` 中写入 `"0.4": { "rebound": 0.50 }`，即把第一排第五颗钉子的高速反弹系数设为 0.50。缺省高速反弹系数为 0.42，法向接近速度不超过 32 个游戏坐标单位/秒时用 0.06，摩擦系数为 0.18。参数范围为 0～1。每次新建对局都读取并保存完整规则，已在进行的局沿用开台配置。调整时同时更新 `version`，便于比较。

每次产生碰撞冲量都记录物理 tick、该步内的碰撞时间比例、投币序号、钉子行列、币心和钉心位置、钉排横向速度、接触法线、碰前碰后速度与自转、有效系数及单位质量的法向和切向冲量。局内用 `gameId + coinId` 对应碰钉和进槽事件。坐标以游戏坐标为单位，速度按秒，自转按弧度/秒。分槽事件还包含槽号、位置和积分。完整盘面保存台面堆叠、排队和在途的币、造塔、转盘和待发奖励。

数据位于 `data/solo/live/matches.sqlite`，可用 `COIN_SOLO_DATA` 指定其他目录。SQLite 的同一事务提交盘面与该批物理事件，操作回执按玩家和操作编号去重。钱包扣币、奖票入账和归档都由服务端执行。玩法面板可以按当前匿名身份导出 JSONL。身份存在 HttpOnly Cookie 中，跨设备账户与正式兑奖仍待实现。

## 后续部署设计

这份设计按「一名玩家一台机、金币和宝物归属本局」规划。Redis 保存正在进行的对局，Go 接收输入并执行物理计算，PostgreSQL 保存可查询的历史。玩家看到投币成功时，盘面、扣币和操作回执已经一起写入 Redis。归档进度有单独的记录。

## 1. 组件选型

| 层 | 首版选型 | 项目中的职责 |
| --- | --- | --- |
| Web 入口 | NGINX | 提供 H5 静态文件，同域转发 HTTP 和 WebSocket。线上入口终止 TLS，转发 WebSocket Upgrade。本机开发可直连 Go。[NGINX 文档](https://nginx.org/en/docs/http/websocket.html) |
| HTTP 框架 | Go 标准库 `net/http` + `chi/v5` | 建立匿名会话、开局或续局、检查健康状态。chi 能直接使用标准 HTTP 处理器，适合这组数量较少的接口。[chi](https://pkg.go.dev/github.com/go-chi/chi/v5) |
| 实时通信 | `github.com/coder/websocket` | 在同一 HTTP 服务上接入浏览器原生 WebSocket。首版使用 JSON 消息，包含协议版本、对局编号与操作编号。[coder/websocket](https://pkg.go.dev/github.com/coder/websocket) |
| 在线状态与消息 | Redis + `go-redis/v9` | 保存盘面、余额、输入、回执和机台归属。用 Redis Streams 保存待处理输入和待归档事件，用短 Lua 脚本校验版本并提交结果。[go-redis](https://redis.io/docs/latest/develop/clients/go/) · [Redis 脚本](https://redis.io/docs/latest/develop/programmability/eval-intro/) |
| 历史库 | PostgreSQL + `pgx/v5/pgxpool`，SQL 迁移用 `goose` | 保存对局、操作轨迹、金币流水和盘面快照。归档进程使用连接池按批次写事务。[pgxpool](https://pkg.go.dev/github.com/jackc/pgx/v5/pgxpool) · [goose](https://github.com/pressly/goose) |
| 部署与观测 | Docker Compose，本地结构化日志用 `slog`，指标用 Prometheus | 两个 Go 进程共用一个镜像，分别以 `game`、`archive` 模式运行。后续上 Kubernetes 时可以独立滚动更新和扩容。[Prometheus Go 指标](https://prometheus.io/docs/guides/go-application/) |

## 2. 一局游戏经过哪些组件

```mermaid
flowchart TD
  B["PC / 手机 H5"] <-->|"HTTPS / WSS"| N["NGINX"]
  N <-->|"HTTP / WebSocket"| G["Go game · 会话和连接"]
  G -->|"追加玩家指令"| I["Redis Stream · 待处理输入"]
  I --> S["Go game · 机台物理循环"]
  R["Redis · 盘面、余额、回执"] -->|"读取已提交盘面"| S
  S -->|"提交新帧"| C["Redis Lua · 校验并提交"]
  C --> R
  C --> E["Redis Stream · 待归档事件和快照"]
  R -->|"操作回执、画面快照"| G
  E --> A["Go archive · 消费组"]
  A -->|"批量事务"| P["PostgreSQL"]
  A -->|"事务提交后 XACK"| E
```

图中两处 Go game 是同一个进程内的两个模块，Redis 方框也属于同一套 Redis。Go 可以临时持有连接、解析后的盘面和一次物理计算的工作区。其他实例接手所需的数据都能从 Redis 读到。

**入口中间件顺序。** NGINX 转发请求后，Go 依次建立请求 ID 和访问日志上下文、处理 panic、执行建连限流，再进入会话及机台授权。普通 HTTP 接口在路由层限制请求体和处理时间。WebSocket 路由校验 Origin 后升级连接，对每条消息执行大小限制、类型与字段校验、玩家操作限流，再写入输入流。余额、冷却和最终投币资格由机台循环统一裁定。慢客户端可以跳过过时画面，操作回执始终可按 ID 查询。

### 从进入游戏到看到一次掉币

1. **开局或续局。** 浏览器调用 `POST /api/sessions` 获取服务端签发的匿名会话 Cookie，再调用 `POST /api/matches/current` 打开自己的机台。服务端原子地查找或创建当前局，避免两个标签页同时领取初始金币。浏览器连接 `/ws` 时校验会话、来源和对局归属。首次连接和续连都先返回完整盘面、余额、宝物和当前帧。
2. **瞄准和投币。** H5 把 PC 鼠标、移动端触控和滑条都换算为 0–100 的横向坐标。位置变化发送 `aim`，空格或按钮发送 `drop`。每条指令带对局 ID、唯一操作 ID、客户端序号和横坐标。投币消息自带按下瞬间的位置。Go 给输入加上接收时间并追加到该局输入流。客户端保留待确认投币的 ID，重连仍使用原 ID。
3. **计算和生效。** 每台活跃机由一个实例推进。它读取盘面和上次处理到的输入 ID，按输入流顺序取出指令，校验余额、冷却及本局状态，按 1/60 秒固定步长计算碰撞、堆叠、推板和出口。短 Lua 脚本首先检查机台所有权及旧版本，再一起写入新盘面、扣币或派奖结果、输入游标、回执和归档事件。物理计算在 Go 内完成。旧版本提交失败时重新读盘面；同一操作 ID 只产生一次业务效果。[Redis 脚本执行语义](https://redis.io/docs/latest/develop/programmability/eval-intro/)
4. **回包和画面。** 输入进入队列后处于待处理状态。网关从已提交的 Redis 回执中取出接受或拒绝结果，返回操作 ID、生效帧、原因或最新余额。以约 15 Hz 推送已提交的展示状态，客户端用稳定的物体 ID 插值显示。拒绝投币也保存回执。客户端重连时提交未确认的操作 ID，网关查询原回执，尚无结果的可以用原 ID 重试。多实例时，接入 WebSocket 的实例同样可以从 Redis 读回执和盘面。
5. **异步归档。** 归档进程用 `XREADGROUP` 分批读取事件，按本局事件序号写 PostgreSQL。在同一事务内插入历史事件、相应流水或快照，更新归档进度。事务提交成功再 `XACK`。消费者重启时先接管超时未确认记录；如果数据库已提交而 Redis 尚未收到确认，重复处理会命中唯一键，余额流水只记一次。清理 Stream 以连续归档进度为界。[Redis 消费组](https://redis.io/docs/latest/commands/xreadgroup/) · [XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/) · [PostgreSQL 冲突处理](https://www.postgresql.org/docs/current/sql-insert.html)

## 3. 在线数据与历史数据

| 位置 | 记录 | 核心字段与用途 |
| --- | --- | --- |
| Redis | 对局当前状态 | 玩家和对局 ID、模拟帧、盘面版本、下一个物体 ID、余额、分数、宝物、有效瞄准位置、投币冷却和破产计时。每枚币有稳定 ID、位置、速度、所在层、堆叠数、离地高度、垂直速度和静止状态。保存推板与出口相位所需的模拟时钟，以及物理版本和随机数状态。 |
| Redis | 输入流、操作回执、机台所有权 | 每局的输入游标和回执支持重试。在线机台索引用于实例重启后找回需要运行的对局。机台所有权带租期及递增的接管编号，每次写入都校验该编号。 |
| Redis | 归档流 | 保存已经生效的操作、拒绝结果、掉币、派奖、开局和结束事件。初始盘面及周期快照随事件保存当时的不可变副本，归档进程读到的是该帧的内容。 |
| PostgreSQL | `matches`、`match_events` | 前者记录归属、起止时间和物理版本。后者用 `(match_id, event_seq)` 唯一标识事件，保存操作 ID、服务端时间、生效帧、顺序、横坐标和结果，可按局及时间查询。 |
| PostgreSQL | `coin_ledger`、`match_snapshots` | 流水保存事件对应的金币增减与结余，以事件及分录序号去重。快照以局和帧为键，保存完整状态及覆盖到的事件序号。回放从目标帧之前的最近快照开始。 |

**怎样回答“第 12 秒点在哪里”。** 操作日志保留服务端接收时间、实际生效帧、同帧顺序和横坐标，即使一秒内投两次也能区分。有效瞄准变化逐条记入事件；浏览器屏幕像素、视觉粒子和音效留在客户端。还原“当时金币在哪里”可以先按每秒一份完整快照设计，再用同版本物理引擎、输入及随机状态回放到目标帧。上线前对快照恢复和逐帧回放做一致性测试。

**归档顺序。** 首版每个归档流由一个消费者顺序提交，先处理遗留的待确认批次，再读新的批次。事件编号有缺口时保留缺口之后的记录，进度停在最后连续的位置。扩容优先拆分不同机台的流，同一局的事件仍按顺序落库。

首版使用一个独立的 Redis 主库，机台状态按局批量读写。每次提交的耗时和状态字节数都纳入压测。将来使用 Redis Cluster 时，将每局分配到固定分片，让该机台的盘面、输入、回执和所在分片的归档流使用相同的 hash tag，确保原子脚本涉及的键同槽。[Redis Cluster 键槽](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/)

## 4. 重启和故障时的行为

| 故障 | 玩家看到什么 | 服务如何恢复 |
| --- | --- | --- |
| 手机断网或 Go 滚动发布 | 暂时显示重连中，待确认投币保留原操作编号 | 新连接取 Redis 最新快照和回执。新计算实例取得机台租约后，从已提交帧和输入游标继续；旧实例的过期写入会被拒绝。 |
| PostgreSQL 或归档进程中断 | Redis 有容量时，在线对局照常推进，历史查询可能滞后 | 恢复后补写积压，归档完成前保留未确认事件。根据磁盘、Redis 内存与积压时间设水位，容量逼近上限时暂停接收新增操作并明确告知客户端。 |
| Redis 暂时不可达 | 页面停在最后一次已确认的盘面，显示重连中 | Go 暂停推进和成功回执。Redis 恢复后检查机台版本和所有权，再恢复对局。 |
| Redis 持久数据受损或主从回退 | 受影响机台进入恢复状态 | 先核对 PostgreSQL 连续归档进度、Redis 游标和可用日志，再选择一致的恢复点。仅在 Redis 中已确认、尚未持久保存或归档的尾部有丢失风险。 |

**确认边界要在部署时选定。** 本机首版可用 Redis AOF 每秒同步、独立数据卷和 `noeviction`；活动对局、操作回执和待归档事件按生命周期清理。Go 进程重启能从 Redis 续局。Redis 主机断电可能损失最近约一秒写入，异步复制切换也可能回退已确认写入。若产品要求这类故障下扣币或派奖也零丢失，应把关键回执延后至 PostgreSQL 事务提交，再向玩家报成功；盘面与轨迹仍可走原有链路。[Redis 持久化](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/) · [Redis 复制](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/)

## 5. Go 项目边界、部署与验收

| Go 目录 | 职责 |
| --- | --- |
| `cmd/coinbandit` | 根据启动模式装配 `game` 或 `archive`，管理连接池、就绪状态和优雅退出。 |
| `internal/transport` | chi 路由、匿名会话、WebSocket 升级、消息大小与频率限制、重连及回执。HTTP 建连超时与长连接的读写心跳分别配置。 |
| `internal/match`、`internal/physics` | 前者管理命令、机台归属与结算，后者接收盘面和固定步长、返回新盘面及掉落结果。物理包可以脱离网络和数据库运行测试。 |
| `internal/store/redis` | 在线盘面与输入流、带版本校验的原子提交、去重回执、活动机台索引。 |
| `internal/archive`、`migrations` | Stream 消费与接管、PostgreSQL 事务、进度和 SQL 迁移。 |

**本地与上云。** 首版可用 Compose 管理入口、game、archive、Redis 和 PostgreSQL，开发入口只绑定 `127.0.0.1`。Redis 和 PostgreSQL 使用各自的持久卷，只在内部网络提供服务。上云时，game 与 archive 各自作为 Kubernetes Deployment，入口使用已有支持 WebSocket 的网关，数据层可接托管 Redis 和 PostgreSQL。SQL 迁移作为独立发布步骤。

**迁移与验收顺序。**

1. 将现有物理引擎和投币、派奖、宝物及开局规则迁到 Go，用已有测试场景对照验证。重点看堆叠、静止抖动、出口 3.8 秒周期和跌落中途恢复。为旧的浏览器存档保留本地版本；首版在线局由服务端初始化。[前端物理引擎](../games/src/core/pusher.ts) · [游戏逻辑](../games/src/core/match.ts) · [物理测试](../games/tests/physics.test.ts)
2. 打通一台机的 Redis 提交与 WebSocket 往返。验证空格投币使用按下瞬间的横坐标、手机触控能续局、重复指令只扣一次。分别在提交前、提交后回包前终止 Go 进程，再连接核对盘面和余额。
3. 接入归档，验证 PostgreSQL 暂停和恢复、写库后确认前终止消费者、历史快照与操作轨迹回放。以某一秒的多次瞄准和投币为样本，核对顺序、坐标及派奖。
4. 按预计的活跃机台数压测约 200 枚物体的盘面。记录每帧计算加 Redis 读写的 P99、投币回执 P99、推送带宽、AOF 写入量以及最旧未归档事件的年龄。60 Hz 的单步时间预算约 16.7 ms，推送频率和快照间隔都是待压测的起始值。
