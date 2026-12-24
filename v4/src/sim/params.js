/* 单板物理的全部可调参数。单位：米、秒、千克、牛、弧度、帕；角度写成 xx * DEG。
   标【实测】的数来自公开资料，出处见 docs/physics.md；标【估计】的是按常识或校准取的。 */
export const DEG = Math.PI / 180;

export const PARAMS = {
  step: 1 / 240, // 内部固定子步；外部传入任意 dt 都会切成整数个子步
  g: 9.81,
  assist: 'standard', // casual 休闲 | standard 标准 | real 写实
  stance: 'regular', // regular 左脚在前（右侧刃 = 脚尖刃）| goofy 右脚在前

  keys: { slow: 3, slowV: [4, 9], // 键盘（开关量）→ 转向强度。单位 1/s 的都是“每秒走多少满舵”
    start: 6, fast: 6, // 刚按下时的速度，按住 0.3 s 后的速度：轻点 0.1 s 约七成舵，只修一点方向
    first: 0.8, full: 1.0, // 按住先到八成，按满 1 s 才给满舵：轻点微调、长按深弯
    kick: 0.16, // 按下的瞬间先给这么多，省掉从零爬起来的那几十毫秒
    follow: 60, // 身体跟上按键的快慢 1/s
    release: 12, cross: 16, // 松开回中；按反方向时先回中
    analog: 22, // 手柄只做很轻的平滑 1/s
  },

  keysWall: { start: 4.4, fast: 5, first: 0.7, full: 1, kick: 0.16, release: 4.5, cross: 8, analog: 22 }, // 半管墙上用的按键曲线，慢一点

  // 两脚拧板（起弯、松手、换向的头几百毫秒）：angle / slow 中速、低速时板头最多先拧过去多少；fast 高速时剩几成；freq 拧的快慢 rad/s；fade 按住不放时多久收掉 s；press 起弯、换刃时伸腿压住刃，身体往下落最多用掉几成体重（平时 0.42）；edge 拧板时刃角跟着多立几倍；out 松手和换刃时刃比身子先放平多少（膝踝往外让，重心随后从板上越过去）；flat 反向拧要等刃放平到多少才开始、才放开
  snap: { angle: 13 * DEG, slow: 9.5 * DEG, fast: 1.1, freq: 15, fade: 0.3, press: 0.42, edge: 2.2, out: 0.85, flat: [4 * DEG, 14 * DEG] },

  board: { // 一块 156 cm 全能板【估计，取常见产品规格的中间值】
    length: 1.56, // 总长
    effEdge: 1.17, // 有效刃长
    waist: 0.252, // 腰宽
    sidecut: 8.2, // 侧切半径 Rsc
    EI: 240, // 弯曲刚度 N·m²，限制软雪里能弯多深
    camber: 0.006, // 反拱高度；越大两端压力越高
    segments: 9, // 沿有效刃的采样段数
    yawInertia: 2.6, // 板和下半身绕竖轴的转动惯量 kg·m²
    drift: 0.22, // 高速漂弯时可用侧向力比纯走刃少多少（按打滑后剪切力降到 0.74 倍取）
    slideOut: 34 * DEG, // 雪面完全抓不住、还满舵时，板会横过去多少
    detwist: 1.0, // 板头板尾扭平的程度：受力越大，实际弯曲越小
  },

  body: {
    mass: 80, // 人 + 装备 + 板
    legStand: 0.93, // 站姿时质心到雪面的距离
    legCrouch: 0.60, // 蹲姿
    legMax: 1.04, // 腿完全伸直
    legMin: 0.42, // 压到底
    legExt: 3.4, legExtAcc: 45, // 腿伸长的最大速度 m/s 和加速度 m/s²：腿部几百牛推动约 14 kg 的板、靴和小腿
    legFreq: 1.55, // 腿部悬挂固有频率 Hz
    legDamp: 0.85, // 阻尼比
    pump: 2.2, // 蹲过再站起来时，腿比平时硬多少倍（主动蹬地做功）
    cdaStand: 0.55, // 站姿阻力面积 Cd·A，m²【估计】
    cdaTuck: 0.27, // 蹲姿
    cdaBrake: 0.68, // 横板刹车时正对来风
    edgeFreq: 25, edgeRate: 6.5, // 脚踝、膝盖改变刃角的带宽 rad/s 和最大角速度 rad/s
    leanFreq: 5.6, // 倾身控制带宽 rad/s
    leanRecover: 9, // 平衡余量的恢复速度 rad/s²
    copLat: 0.1, copFore: 0.27, // 脚下压力中心能横向 / 前后移动的距离 m（板宽一半、站距一半）
    ankle: 0.4, // 按键刚按下时，脚踝先压刃占多少：重心还没倒过去，刃和板已经开始动【估计，按 80 ms 内看得见反应校准】
    soft: 2.8, give: 0.05, // 支持力超过几倍重力后，腿有行程就顺着压，超出部分只剩几成（assists.soak 决定做到几成）【校准：半管落回弧面 3–3.8 g】
    fold: 12 * DEG, early: 5 * DEG, lead2: 14 * DEG, // 弯里踝膝胯往弯里折，立刃比身体多几度；换刃、松手时刃最多比身体早走几度；起弯时刃最多领先身体几度；身体倒的速度有几成直接带着板转
    lead: 0.8, // 板向的前馈：立刃后先按目标弧线转到几成
    twist: 75, // 上下身反拧能给板的最大力矩 N·m
    maxLean: 66 * DEG, // 主动倾身上限
    maxEdge: 72 * DEG,
    angulation: 20 * DEG, // 刃角最多比倾身多多少（踝、膝、胯往弯里折）
    Ispin: [1.5, 3.4], // 绕身体竖轴的转动惯量 [收身, 展开] kg·m²
    Iflip: [6.5, 13.5], // 绕横轴 / 板长轴的转动惯量 [收身, 展开]
  },

  push: { // 起跳
    charge: 0.45, // 压板压满需要的时间 s（身体蹲下去也要这么久）
    hold: 1.1, // 压满后保持多久开始泄力
    speed: 2.05, // 蓄满时蹬直瞬间质心的离地速度 m/s；平地 ollie 板离地约 0.35 m
    fast: 0.38, // 有速度时板先被雪面压弯，回弹更足：13 m/s 以上离地速度多这么多
    wait: 0.25, lip: 0.72, // 起跳时机：松手后最多等多少秒找包沿；按着不放时，预计能飞多少秒以上就借包顶蹬出去
    accel: 11, // 蓄满时蹬伸超过重力的加速度 m/s²（支撑力约 2.1 倍体重），从松手到离地约 0.25 s
    arrest: 14, // 刹住下蹲势头的阻尼 1/s
    pop: 0.4, // 板尾回弹额外给的速度 m/s
    Lspin: 13.5, // 预转能存进身体的最大角动量 kg·m²/s
    Lflip: 46, // 空翻方向的最大角动量
    passive: 0.45, // 没有蹬伸、直接飞出台口时，预转只有这个比例
  },

  lip: { lead: 0.17, accel: 18, inside: 1.7, safe: 0.3, max: 2.5, turn: 4.2, aim: 1.1, back: 0.2, brake: 1.5, keep: 0.8, go: [1.2, 2.6] }, // back：贴着沿口横滑时往管里拐的侧向加速度 g；brake：还在往外漂时，每 m/s 再加多少 m/s²；keep：离开陡墙多少秒后不再管；go：往外冲的速度 m/s 低于前者才这样收，超过后者完全不管；safe：预计飞回来时至少离沿口多远才放行 m；max：出沿时往里补的速度上限 m/s；aim：转身对准落回方向的力度。其余是凹墙出沿：提前多少秒蹬、蹬伸加速度、希望落回沿口以内多少米、出沿时最多带多快的转身 rad/s

  air: {
    legTuck: 0.62, legOpen: 0.88, // 空中质心到板的距离
    ollie: 0.3, // 蓄满起跳后提膝的幅度 m
    legFreq: 9, legAcc: 45, legVel: 3.4, // 空中收腿伸腿的带宽 rad/s、最大加速度 m/s²、最大速度 m/s
    shapeRate: 5.5, // 收身 / 展开的快慢 1/s
    twistMax: 32 * DEG, twistRate: 3.2, // 不靠角动量、只靠上下身反拧能拨动板的角度
    tiltMax: 24 * DEG, tiltRate: 2.6, // 抬腿让板贴合落地坡面的角度
    bail: 2.8, // 要倒栽时靠甩四肢翻身的最快角速度 rad/s【估计】
    cda: 0.5,
  },

  land: {
    tiltClean: 17 * DEG, tiltHand: 34 * DEG, tiltCrash: 52 * DEG, // 板面与坡面夹角
    yawClean: 18 * DEG, yawHand: 42 * DEG, yawCrash: 62 * DEG, // 板向与速度方向夹角（倒滑也算正）
    legHand: 1.13, legCrash: 1.36, // 法向落地速度 ÷ 腿和雪能吸收的速度
    snowAbsorb: 0.75, // 每米松雪折算成多少米腿部行程【估计】
  },

  edge: {
    v0: 0.11, // 刃从“咬住”到“滑动”的过渡速度 m/s
    kinetic: 0.74, // 打滑后剪切力相对临界值的比例【文献只说动态小于静态，数值为估计】
    kShear: 3.2, // 刃槽压实后等效剪切面积的放大系数【校准】
    catchGain: 2.6, // 迎着滑动方向的刃吃雪时，力的放大倍数
    iceScrape: 0.3, // 冰上整条刃横着刮，比走弯时多出来的阻力比例【校准：13° 冰坡 12 m/s 约 90 m 基本刹住】
    catchMin: 0.9, // 侧滑速度超过它才可能卡刃 m/s
  },

  // H 雪硬度 N/m³，S 剪切强度 Pa（1 N/mm³ = 1e9 N/m³，1 N/mm² = 1e6 Pa）；mu 滑动摩擦系数；
  // lat 板底平放时的横向摩擦角；rho 密度；hRef 是 terrain.surface().hardness 的参考值
  snow: {
    groomed: { H: 1.6e8, S: 1.25e5, mu: 0.034, lat: 8 * DEG, rho: 480, hRef: 0.65 }, // 【实测】休闲压雪道 H 0.16 N/mm³
    windpack: { H: 6e7, S: 7e4, mu: 0.047, turn: 0.55, lat: 8 * DEG, rho: 380, hRef: 0.55 },
    crust: { H: 4e7, S: 5.5e4, mu: 0.042, lat: 6 * DEG, rho: 350, hRef: 0.6 },
    powder: { H: 9.5e3, S: 2.6e3, mu: 0.033, lat: 12 * DEG, rho: 110, hRef: 0.15 },
    ice: { H: 3e10, S: 2.0e5, mu: 0.002, lat: 8 * DEG, rho: 900, hRef: 0.95 },
    lake: { H: 6e10, S: 2.4e5, mu: 0.012, lat: 1.5 * DEG, rho: 917, hRef: 1 },
    rock: { H: 1e12, S: 0, mu: 0.38, lat: 20 * DEG, rho: 0, hRef: 1 },
    wood: { H: 1e12, S: 0, mu: 0.09, lat: 5 * DEG, rho: 0, hRef: 1 },
  },
  // 雪的厚薄对速度和转弯的影响，按真实雪深连续变化 [厚度 m, 值]。drag：每 (m/s)² 多出来的减速度；turn：同样打满舵，弯能压多急
  depth: { drag: [[0, 0], [0.1, 0], [0.15, 0.0006], [0.3, 0.0026], [0.6, 0.0056], [1.2, 0.0095]], turn: [[0, 1], [0.05, 0.78], [0.15, 0.47], [0.3, 0.39], [0.6, 0.3], [1.2, 0.24]] },
  powder: {
    lift: 9.5, // 达到这个速度时，雪的动升力让陷深减半左右 m/s
    pack: 0.7, // 低速时压实松雪耗的功，按“载荷 × 陷深 ÷ 板长”的几成算【估计】
    drag: 0.16, // 推雪阻力系数：F = drag · rho · 腰宽 · 陷深 · v²
    fresh: 0.28, // freshSnow = 1 时额外的松雪厚度 m
    backLean: 9 * DEG, // 粉雪里需要的后坐角
    dive: 0.10, // 陷深超过它才会板头扎雪 m
  },
  friction: { tBest: -3, tCold: 0.0021, tWet: 0.006, vUp: 0.0065, glide: 0.74, glideV: [6, 16] }, // 最低点温度 °C、每 °C² 变冷增量比例、每 °C 融雪增量、每 m/s 增量比例；慢速滑行时打几折、从多快到多快恢复原值（平地松手能溜得远一点）
  rhoAir: 1.12, // 约 1500 m、−5 °C

  crash: {
    mu: 0.36, muIce: 0.15, edge: 0.75, edgeIce: 0.2, bounce: 0.22, plough: 0.22, muGrow: 0.2, // 身体在压雪、冰上的摩擦系数；板横过来啃雪的摩擦；硬雪上的回弹；粉雪里每米掉多少比例的速度（再乘陷入深度）；逐渐止滑（手脚刨雪）的增长 1/s
    minTime: 1.1, maxTime: 7, getup: 1.0, // 真人摔倒：至少躺多久、最多滑多久、爬起来多久（写实档）；其它档见 assists.rise
   
    maxSpin: 9, // 翻滚角速度上限 rad/s：四肢张开、肌肉绷住，转不了更快【估计】
    trip: 0.13, tripT: 0.09, // 卡刃、扎头时雪拽掉多少比例的速度，以及拽多久 s【估计】
    brace: 90, // 手撑背顶、不让自己倒栽的最大角加速度 rad/s²【估计】
    legF: 4.5, legRest: 0.62, // 摔的时候腿最多扛几倍体重；滑停时半屈的长度 m
  },
  hit: { rider: 0.27, look: 9, sapling: 3.4, brush: 0.16 }, // 碰撞半径；障碍缓存半径；低于这个高度的幼树会被压弯 m；从幼树里穿过去的阻力（每米、每米树高掉多少比例的速度）
  /* 看路避让（只有休闲、标准档）：最多看多远 m、提前几秒、反应滞后 s、最大侧向偏置 g、按着键时最多把弯放宽几成、想留的净空 m、离撞上还有几秒时开始和完全起作用、偏置变化的快慢 1/s */
  guard: { vMin: 3, far: 42, ahead: 2.1, lag: 0.15, acc: 0.75, ease: 0.45, margin: 0.7, ttc: [2.8, 1.5], rate: 9, crowdV: [5.5, 9.5], crowdAcc: 6.5, // crowd：障碍密的地方，从多快开始自动收着滑
    load: [0.9, 1.1], side: 0.28, dropAcc: 9, straight: 0.8 }, // 前方大落差：预计落地负荷到多少开始管、到多少全力管；往旁边偏多少 g；收速的减速度 m/s²
  // 按住 W 主动发力（drive.js）。acc：平地上各速度的平均推进加速度 [m/s, m/s²]；坡上往下扑另加 dive，过了 fade 里的速度逐渐没有；上坡另加 climb；软雪里再抵掉 res 成雪阻
  drive: {
    acc: [[0, 2.6], [3, 2.5], [5, 1.9], [7, 1.15], [8.7, 0.45], [10, 0.12], [12, 0]], dive: 1, slope: [0.04, 0.068], fade: [9, 15.5, 27], climb: 0.8, res: 0.28, resMax: 2.6, resV: [6, 12],
    up: 5, off: 5, skate: [4.2, 5.2], tuck: [10, 12], steep: [0.11, 0.16], period: [0.9, 0.7, 1.05], auto: [1.6, 3], // 发力和收力多快 1/s；蹬行的上限（带回差）；多快、多陡改成俯身；蹬行周期（慢、快）和压板周期；自动蹬的速度
  },
  move: {
    skateMax: 3.4, // 领航员估算用：蹬着走大约多快
    hikeFlat: 1.35, hikeTurn: 2.2, hikeMaxSlope: 63 * DEG, strap: 1.8, strapHurry: 2.5, // 徒步：平地速度、转身速度、能走的最陡坡、穿脱板时间、按着操作键时加快几倍
    liftSpeed: 5,
  },
  /* 步行：up / down 上坡、下坡的角度 → 速度 m/s，across 横着走过很陡的坡时最快多少；snow、rock 雪坡和岩壁最陡爬多陡（正切），sit 不动时多陡就站不住，slideAt 往下走时多陡改成坐着滑；
     step 能直接跨过的高度 m，jump 起跳速度 m/s，turn 转身 rad/s，off / on 脱板、上板用时 s，beside 人站在离板多远的地方 m，slow 多慢才能脱板 m/s，runOn 跑多快时直接跳上板 m/s */
  walk: { up: [[0, 3.35], [15, 2.55], [25, 1.95], [35, 1.4], [45, 1.0], [55, 0.8], [63, 0.6], [71, 0.42], [79, 0.24]], down: [[0, 3.35], [12, 3.4], [25, 2.7], [35, 1.9], [48, 1.2], [60, 0.7]], across: 1.5, snow: 2.9, rock: 1.19, sit: 1.33, slideAt: 0.66, step: 0.62, jump: 2.75, turn: 8, off: 0.58, on: 1.05, hop: 0.63, tail: 0.6, beside: 0.50, slow: 3, runOn: 1.9 },
  /* 低速脱困：低于 on（m/s）开始管、高于 off 放手；turn 原地拧板的角速度；push 陷雪时腿往前拱的平均推力 N；climb 能帮着蹬上去的最大坡度（正弦）；hop 原地跳时往前蹬的力 N；heed 按着方向时听玩家的程度。
     窄沟（两侧 span 米内都高出 rise 米以上）：calm 横着荡的速度每秒掉多少比例，hold 再加的固定减速度 m/s²，stop 按住刹车时的减速度 m/s²，vmax 按 W 时多快以下帮着把板头拧到沟的方向 m/s */
  escape: { on: 1.5, off: 2.2, turn: 2.3, push: 190, climb: 0.42, hop: 620, heed: 1.6, gut: { span: 7, rise: 2.5, calm: 1.6, hold: 1.5, stop: 6.5, vmax: 9 } },
  rewind: { every: 0.1, span: 12 }, // 倒带快照间隔和总时长
  stuck: { warn: 4, rescue: 9, loop: 22 }, // loop：一直在 6 m 圈子里打转多久也算卡住 s。
  // 有操作却动不了：提示 / 自动送回安全点
  /* 压弯的节奏：弯里过载把腿压下去，换刃时蹬直，做的功变成速度。work 一次换刃最多给多少 J/kg（约 200 J 的腿部功），full 攒满需要的“多余过载 × 时间” g·s，time 释放用多久 s */
  flow: { work: 2.6, full: 0.42, time: 0.28, rise: 0.38 }, // rise：弯里比直滑多蹲多少，换刃时就升起多少
  /* 站着滑陡坡时，骑手会微微搓着控速；蹲下就不控了。from 比它缓的坡不管，v 开始和完全起作用的速度 m/s，k 抵掉多出来的坡度的几成 */
  cruise: { from: 14 * DEG, v: [17, 26], k: 0.95 },
  look: { ahead: 0.75, freq: 5.5, maxRate: 4.2, maxYaw: 62 * DEG },

  // 辅助三档。leanAcc 倾身可用的角加速度。steady：平衡余量平时每秒恢复几成，快速连着换刃时不会一直亏着（leanWall、lean0、balWall、quickWall 是在半管里的，wallMem 离开陡墙多少秒后才换回平地那套），bal 平衡余量（rad/s），hold 能长期维持的纠正角加速度（超出部分消耗余量）；travMax 一直按着时最多横到偏离滚落线多少度；glide 横到这个角度时还要剩多少下滑加速度（g）；rmin 低速时最紧的弯半径 m；cruise 站着滑陡坡时自动控速的力度；lean 倾身跟手的快慢；feel 感觉到打滑后自动减小倾身的比例；guard 防卡刃；
  // grip 主动限制在雪面抓地能力内的比例；back 粉雪自动后坐；leg 腿能扛的力（体重倍数）；tol 落地与碰撞容忍；
  // gmax 满舵时目标侧向加速度（g）；fall 静止时自动转向下坡；trav 一直按住转向时，转到横切山坡就不再往山上拐；air 空中自动调整收展和板面；twistK 反拧力矩倍数；hit 正面撞上障碍会摔的速度 m/s，graze 只是擦到边时这个速度放宽几倍；lip 出沿后落回墙内多深的倍数（落得越靠近沿口，过底时越轻）；snap 两脚拧板的力度；quick 刚按下时脚踝先压刃、板先转的程度；soak 重落地时顺势屈腿摊平峰值的程度；slam 贴着雪冲进沟底、陡壁，腿压到底后还剩多少速度会摔 m/s；buffer 小颠小落差时自动找平脚下角度的程度；timing 帮忙挑起跳时机的程度；avoid 看路避让的力度；cliff 前方落差必摔时收速的力度；stone 在露岩上擦多久会摔 s（按 8 m/s 折算）；glideK 松雪压实、推雪的阻力打几折；rise 摔倒后：至少躺多久 s、滑到多慢就能顺势站起来 m/s、之后每秒放宽多少、站起来用多久 s、手脚刨雪止滑的力度；slowSafe 低于这个速度失去平衡时手撑一下就能站住 m/s
  assists: {
    casual: { drive: 1, snap: 1, key: 1, push: 1, leanAcc: 28, along: 0.9, leanWall: 22, bal: 45, steady: 0.8, hold: 7, feel: 0.95, guard: 1, grip: 1, back: 1, leg: 8, tol: 1.4, gmax: 1.0, fall: 1.4, trav: 1, travMax: 42 * DEG, rmin: 9.5, glide: 0.14, cruise: 1.25, lean: 1.9, air: 1, twistK: 1.25, hit: 8.5, graze: 1.9, slam: 9, lip: 0.43, quick: 1, soak: 1, buffer: 1, timing: 1, avoid: 1.15, cliff: 1, stone: 4.5, glideK: 0.5, slowSafe: 9, rise: { min: 0.4, v: 5.5, grow: 3.5, up: 1.0, dig: 3.5 } },
    standard: { drive: 1, snap: 1, key: 1, push: 1, leanAcc: 24, along: 0.9, leanWall: 16, bal: 30, steady: 0.5, hold: 4, feel: 0.85, guard: 1, grip: 0.92, back: 0.9, leg: 6.2, tol: 1.0, gmax: 1.0, gwall: 1.15, fall: 1.1, trav: 0.95, travMax: 44 * DEG, rmin: 9, glide: 0.12, cruise: 1, lean: 1.9, air: 0.8, twistK: 1, hit: 7, graze: 1.7, slam: 7, lip: 0.46, quick: 1, soak: 1, buffer: 1, timing: 1, avoid: 1, cliff: 1, stone: 3.2, glideK: 0.35, slowSafe: 8, rise: { min: 0.45, v: 6.4, grow: 3.9, up: 1.05, dig: 3 } },
    real: { drive: 0.6, snap: 0.8, key: 0.7, push: 0, leanAcc: 13, along: 0.2, leanWall: 10, wallMem: 3, lean0: 1, balWall: 7, bal: 4, hold: 1.8, feel: 0.4, guard: 0.12, grip: 0.2, back: 0.3, leg: 5, tol: 0.78, gmax: 1.45, fall: 0.6, trav: 0, travMax: 74 * DEG, rmin: 3.1, glide: 0, cruise: 0, lean: 1, air: 0.15, twistK: 0.85, hit: 3.0, graze: 1.15, slam: 3.9, lip: 0.8, quick: 0.3, quickWall: 0, soak: 1, buffer: 0, timing: 0, avoid: 0, cliff: 0, stone: 1.5, glideK: 1, slowSafe: 1.5, rise: { min: 1.1, v: 0.7, grow: 0, up: 1.6, dig: 1 } },
  },
};

export function makeParams(over) {
  const merge = (a, b) => {
    const o = Array.isArray(a) ? a.slice() : { ...a };
    for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] ? merge(a[k], b[k]) : b[k];
    return o;
  };
  return merge(PARAMS, over || {});
}
