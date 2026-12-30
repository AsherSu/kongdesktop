import {
  widget,
  usePersistentState,
  useRef,
  useState,
  useGameLoop,
  setHitRegions,
  playTone,
  overlaps,
  stepBody,
  createBehavior,
} from "@kong/widget"

const arena = { x: 18, y: 62, width: 444, height: 224 }
const buttons = [16, 130, 244, 358].map((x) => ({ x, y: 302, width: 106, height: 42 }))
const fresh = () => ({
  x: 240,
  ticks: 600,
  score: 0,
  drop: 0,
  coin: { x: 230, y: 74, vx: 0, vy: 125, width: 20, height: 20 },
})
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))

export default widget(
  {
    size: [480, 360],
    state: { version: 1 },
    game: { hz: 30, space: "roam" },
    material: { type: "none", fallback: "#00000000" },
  },
  () => {
    const [wallet, save] = usePersistentState<{
      coins: number
      best: number
      skin: boolean
      unlocked: boolean
    }>("wallet", { coins: 0, best: 0, unlocked: false, skin: false })
    const [sound, setSound] = usePersistentState("sound", true)
    const [motion, setMotion] = usePersistentState("motion", true)
    const [message, say] = useState("摸头打招呼 · F8 巡游")
    const [zoom, resize] = useState(1)
    const [yaw, rotate] = useState(0)
    const [waving, wave] = useState(false)
    const [direction, turn] = useState(0)
    const [mini, showGame] = useState(false)
    const [paused, pause] = useState(false)
    const [view, draw] = useState(fresh)
    const round = useRef(fresh())
    const arm = useRef(0)
    const pet = useRef(createBehavior("idle", { idle: { tap: "wave" }, wave: { done: "idle" } }))
    function tone(hz: number) {
      if (sound) playTone(hz, 95, 30)
    }
    function start() {
      round.current = fresh()
      draw({ ...round.current })
      pause(false)
      showGame(true)
      tone(750)
    }
    function greet() {
      pet.current.send("tap")
      arm.current = 36
      wave(true)
      say("收到信号，向你挥手！")
      tone(930)
    }
    function changeSkin() {
      if (!wallet.unlocked && wallet.coins < 3) {
        say("接到 3 枚金币解锁新涂装")
        return
      }
      save((w) => ({ ...w, coins: w.coins - (w.unlocked ? 0 : 3), unlocked: true, skin: !w.skin }))
      say(wallet.skin ? "薄荷绿已装备" : "紫罗兰已装备")
      tone(1020)
    }
    useGameLoop(
      ({ dt, keys, pointer, direction: next }) => {
        if (next !== direction) {
          turn(next)
          if (next) showGame(false)
        }
        if (pet.current.state === "wave" && --arm.current <= 0) {
          pet.current.send("done")
          wave(false)
          say("摸头打招呼 · F8 巡游")
        }
        if (!mini || next) return
        const g = round.current,
          restart = keys.pressed("KeyR"),
          toggle = keys.pressed("KeyP")
        if (restart) {
          start()
          return
        }
        if (!g.ticks) return
        if (!pointer.focused) {
          if (!paused) pause(true)
          return
        }
        if (toggle) {
          pause(!paused)
          return
        }
        if (paused) return
        const move =
          Number(keys.down("KeyD") || keys.down("ArrowRight")) -
          Number(keys.down("KeyA") || keys.down("ArrowLeft"))
        g.x = clamp(pointer.down && pointer.y < 290 ? pointer.x : g.x + move * 255 * dt, 46, 434)
        const coin = g.coin
        stepBody(coin, dt, arena, 62, 0)
        const caught = overlaps(coin, { x: g.x - 24, y: 201, width: 48, height: 82 })
        if (caught || coin.y >= 266) {
          if (caught) {
            g.score++
            tone(680 + g.score * 35)
          }
          g.drop++
          g.coin = { ...coin, x: 40 + ((g.drop * 137) % 380), y: 70, vy: 135 + g.drop * 6 }
        }
        if (--g.ticks === 0) {
          save((w) => ({ ...w, coins: w.coins + g.score, best: Math.max(w.best, g.score) }))
          tone(1160)
        }
        draw({ ...g })
      },
      mini || waving ? 30 : 5,
    )
    const roaming = direction !== 0,
      done = !view.ticks
    const model = {
      zoom: mini ? 0.38 : zoom,
      yaw: mini ? 0 : roaming ? direction * 0.55 : yaw,
      wave: !mini && waving ? 1 : 0,
      skin: wallet.skin ? 1 : 0,
      offset: mini ? (view.x - 240) / 240 : 0,
      lift: mini ? -0.31 : roaming ? -0.35 : 0,
    }
    const head = { x: 195, y: (roaming ? 63 : 0) + 198 - 124 * zoom, width: 90, height: 88 * zoom }
    const body = { x: 178, y: head.y + head.height, width: 124, height: 128 * zoom }
    setHitRegions(roaming ? [head, body] : mini ? [arena, ...buttons] : [head, body, ...buttons])
    const status = mini
      ? done
        ? "本局 +" + view.score + " 金币 · 最高 " + wallet.best
        : paused
          ? "暂停中 · 按 P 继续"
          : Math.ceil(view.ticks / 30) + " 秒  /  已接 " + view.score + " 枚"
      : message
    return (
      <stack>
        {mini ? (
          <panel
            position="absolute"
            left={12}
            top={8}
            right={12}
            bottom={64}
            class="rounded-2xl bg-[#102838]"
          />
        ) : null}
        <gpuScene
          source="main"
          fallbackImage="assets/robot.png"
          fps={motion ? 30 : 0}
          input={{ pointer: motion }}
          uniforms={model}
          transitions={{
            wave: { durationMs: 160 },
            yaw: { durationMs: 200 },
            skin: { durationMs: 220 },
          }}
          onWheel={({ deltaY }) => {
            if (!mini) resize((z) => clamp(z - deltaY / 500, 0.76, 1.05))
          }}
          onPress={() => {
            if (!mini) {
              rotate((v) => (v > 0.8 ? 0 : v + 0.42))
              say("滚轮缩放 · Shift 拖动")
            }
          }}
        />
        {!mini ? (
          <panel
            position="absolute"
            left={head.x}
            top={head.y}
            right={195}
            bottom={360 - head.y - head.height}
            onPress={greet}
          />
        ) : null}
        {mini && !done ? (
          <canvas
            position="absolute"
            left={0}
            top={0}
            right={0}
            bottom={0}
            viewBox={[480, 360]}
            draw={(ctx) => {
              const x = view.coin.x + 10,
                y = view.coin.y + 10
              ctx.fillCircle(x, y, 11, "#DA812D")
              ctx.fillCircle(x, y - 2, 10, "#FFC456")
              ctx.fillCircle(x - 2, y - 4, 5, "#FFF2AC")
              ctx.fillRect(view.x - 23, 282, 46, 3, "#74E7D0")
            }}
          />
        ) : null}
        {!roaming ? (
          <panel
            position="absolute"
            left={16}
            right={16}
            top={12}
            bottom={306}
            class="rounded-2xl bg-[#122E3F]"
          >
            <text
              position="absolute"
              left={6}
              right={326}
              top={0}
              bottom={0}
              class="text-sm font-bold text-[#85F0D7]"
            >
              {mini ? "金币补给站" : "NORI · 巡游"}
            </text>
            <text
              position="absolute"
              left={126}
              right={86}
              top={0}
              bottom={0}
              class="text-xs text-[#E1F4FA]"
            >
              {status}
            </text>
            <text
              position="absolute"
              left={360}
              right={6}
              top={0}
              bottom={0}
              class="text-sm font-bold text-[#FFD078]"
            >
              {wallet.coins} 金币
            </text>
          </panel>
        ) : null}
        {mini ? (
          <text
            position="absolute"
            left={22}
            right={22}
            top={114}
            bottom={212}
            class="text-sm text-[#ACD4E5]"
          >
            {done
              ? "补给完成！点击再来一局"
              : paused
                ? "点击下方「继续游戏」"
                : "A / D 或方向键移动 · 按住鼠标跟随"}
          </text>
        ) : null}
        {!roaming
          ? buttons.map((b, i) => (
              <panel
                key={i}
                position="absolute"
                left={b.x}
                right={480 - b.x - b.width}
                top={b.y}
                bottom={16}
                class={i === 0 ? "rounded-xl bg-[#79E4CD]" : "rounded-xl bg-[#122E3F]"}
                onPress={() => {
                  if (i === 0) {
                    if (!mini || done) start()
                    else pause(!paused)
                  }
                  if (i === 1) {
                    if (mini) {
                      showGame(false)
                      say("摸头打招呼 · F8 巡游")
                    } else changeSkin()
                  }
                  if (i === 2) setSound((v) => !v)
                  if (i === 3) {
                    if (mini) start()
                    else setMotion((v) => !v)
                  }
                }}
              >
                <text
                  position="absolute"
                  left={0}
                  top={0}
                  right={0}
                  bottom={0}
                  class={
                    i === 0
                      ? "text-sm font-bold text-[#102838]"
                      : "text-xs font-bold text-[#E1F4FA]"
                  }
                >
                  {
                    [
                      mini ? (done ? "再来一局" : paused ? "继续游戏" : "暂停游戏") : "接金币",
                      mini ? "返回桌宠" : wallet.unlocked ? "切换涂装" : "新涂装 · 3 币",
                      sound ? "音效 开" : "音效 关",
                      mini ? "重开 · R" : motion ? "动效 开" : "动效 关",
                    ][i]
                  }
                </text>
              </panel>
            ))
          : null}
      </stack>
    )
  },
)
