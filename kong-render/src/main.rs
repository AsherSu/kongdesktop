//! Private newline-delimited pipe protocol. No OS, module loader or host callbacks exposed to JS.
use kong_render::{Renderer, Scene};
use rquickjs::{Context, Function, Runtime};
use serde::Deserialize;
mod patch_wire;
mod fields;
use std::{
    cell::Cell,
    io::{self, BufRead, Read, Write},
    rc::Rc,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    event: String,
    width: f32,
    height: f32,
    data: serde_json::Value,
    target: Option<u32>,
    game: Option<(f32,f32,u16,bool,bool,bool,i8)>,
    #[serde(rename = "gameEdges")]
    game_edges: Option<(u16, u16, bool, bool, bool, i16)>,
    #[serde(rename = "gameWork")]
    game_work: Option<[i32; 4]>,
    key: Option<String>,
    delta: Option<f32>,
    focus: Option<u32>,
    time: Option<u64>,
    #[serde(rename = "sampleTime")]
    sample_time: Option<u64>,
    storage: Option<serde_json::Value>,
    theme: Option<serde_json::Value>,
    settings: Option<serde_json::Value>,
    #[serde(default, rename = "actionResults")]
    action_results: Vec<serde_json::Value>,
}

fn field_mask(permissions: &serde_json::Value) -> Result<u32, String> {
    let mut mask = 0;
    for name in permissions.as_array().ok_or("permissions required")? {
        let &(id, _, _) = fields::FIELDS
            .iter()
            .chain(fields::ACTIONS)
            .find(|(_, _, p)| name == *p)
            .ok_or("unknown permission")?;
        mask |= 1 << (id - 1);
    }
    Ok(mask)
}

// The trusted host already filters the pipe. Repeat the check here before any
// data crosses into JS, including during command-line fixture playback.
fn filter(data: &mut serde_json::Value, mask: u32) {
    data.as_object_mut().unwrap().retain(|key, value| {
        let property = fields::PROPERTIES
            .iter()
            .find(|&&(id, wire, _, _)| key == wire && mask & (1 << (id - 1)) != 0);
        let valid = property.is_some_and(|&(_, wire, kind, max)| match kind {
            "string" => value
                .as_str()
                .is_some_and(|v| v.len() <= (if wire == "docker" { 49152 } else { 512 }) && (wire != "mediaCover" || v == "media:cover")),
            "boolean" => value.is_boolean(),
            _ => value.as_f64().is_some_and(|v| match wire {
                "weather" => (-100.0..=max).contains(&v),
                "calendarWeekday" => (1.0..=max).contains(&v) && v.fract() == 0.,
                _ => (0.0..=max).contains(&v),
            }),
        });
        if !valid {
            *value = serde_json::Value::Null;
        }
        property.is_some()
    });
}
fn line(input: &mut impl BufRead, limit: usize) -> Result<Option<String>, String> {
    let mut s = String::new();
    if input
        .take(limit as u64 + 1)
        .read_line(&mut s)
        .map_err(|e| e.to_string())?
        == 0
    {
        return Ok(None);
    }
    if s.len() > limit || !s.ends_with('\n') {
        return Err("oversized or truncated request".into());
    }
    Ok(Some(s))
}
fn read_package(
    input: &mut impl BufRead,
    output: &mut impl Write,
) -> Result<(serde_json::Value, u32, bool, bool), String> {
    let mut contract: serde_json::Value =
        serde_json::from_str(include_str!("../../kong-plugin-sdk/schema/contract.json"))
            .map_err(|e| e.to_string())?;
    let mut read = || -> Result<serde_json::Value, String> {
        serde_json::from_str(&line(input, 1024 * 1024 + 1)?.ok_or("missing plugin")?)
            .map_err(|e| e.to_string())
    };
    // Retain the original first-line format for V1 and existing fixture tools.
    let mut package = read()?;
    let mut grant = None;
    let mut local_render = false;
    let mut binary = false;
    if package.get("hello").is_some() {
        if package["hello"] != contract["protocol"]
            || package["apiVersion"] != contract["apiVersion"]
        {
            return Err("incompatible widget protocol or package version".into());
        }
        local_render = package["renderer"] == contract["renderer"] || package["renderer"] == 1;
        grant = Some(
            package["allowed"]
                .as_u64()
                .filter(|n| *n <= 0x3fffffff)
                .ok_or("invalid grants")? as u32,
        );
        binary = local_render && package["patchWire"] == 1;
        if binary { contract["patchWire"] = serde_json::json!(1); }
        writeln!(output, "{contract}")
            .and_then(|_| output.flush())
            .map_err(|e| e.to_string())?;
        package = read()?;
    }
    let m = &package["manifest"];
    if m["apiVersion"] == 1
        && (package.get("assets").is_some() || package.to_string().len() > 65536)
    {
        return Err("invalid V1 package".into());
    }
    if m["apiVersion"] == 1 && grant.is_none() {
        return Ok((package, 0, false, false));
    }
    if m["apiVersion"] != contract["apiVersion"] {
        return Err("unsupported widget API version".into());
    }
    if let Some(required) = m.get("requires") {
        let features = contract["features"]
            .as_array()
            .ok_or("missing capabilities")?;
        for feature in required.as_array().ok_or("requires must be an array")? {
            if !features.contains(feature) {
                return Err(format!("unsupported widget capability: {feature}"));
            }
        }
    }
    let allowed = field_mask(&m["permissions"])? & grant.unwrap_or(u32::MAX);
    Ok((package, allowed, local_render, binary))
}

// Console output never writes to the pipe from JS. Drain bounded, quoted
// messages alongside a frame only for a manager-launched worker.
const CONSOLE: &str = r#"(() => {
    const encode=JSON.stringify, string=String, slice=Function.call.bind(String.prototype.slice);
    const code=Function.call.bind(String.prototype.charCodeAt);
    let batch='', count=0;
    const write=level=>(...args)=>{
        if(count>=8)return;
        ++count;
        let text='';
        for(let i=0;i<args.length && text.length<256 && i<16;i++){
            const value=args[i];
            let part;
            try {
                part=value && typeof value==='object' && !(value instanceof Error)
                    ? encode(value) : string(value);
            } catch { part='[unprintable]'; }
            text+= (i?' ':'')+slice(part??'undefined',0,256);
        }
        // A cut between an emoji's surrogate pair must not invalidate the batch.
        const last=code(text,255);
        text=slice(text,0,last>=0xd800 && last<=0xdbff ? 255 : 256);
        if(text)batch+=(batch?',':'')+'["'+level+'",'+encode(text)+']';
    };
    globalThis.console=Object.freeze({
        log:write('info'),info:write('info'),debug:write('debug'),warn:write('warn'),error:write('error')
    });
    return ()=>{const result=batch;batch='';count=0;return result};
})()"#;

fn run() -> Result<(), String> {
    let capture = std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--console");
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut patches = patch_wire::PatchWriter::default();
    let (package, allowed, local_render, binary) = read_package(&mut input, &mut output)?;
    let script = package["script"].as_str().ok_or("missing script")?;
    let v2 = package["manifest"]["apiVersion"] == 2;
    let rt = Runtime::new().map_err(|e| e.to_string())?;
    rt.set_memory_limit(12 * 1024 * 1024);
    rt.set_max_stack_size(384 * 1024);
    let deadline = Rc::new(Cell::new(Instant::now()));
    let clock = deadline.clone();
    rt.set_interrupt_handler(Some(Box::new(move || Instant::now() >= clock.get())));
    let context = Context::full(&rt).map_err(|e| e.to_string())?;
    context.with(|ctx| -> Result<(), String> {
        deadline.set(Instant::now() + Duration::from_millis(100));
        let drain: Function = ctx.eval(CONSOLE).map_err(|e| e.to_string())?;
        let mut window = Instant::now();
        let mut remaining = 24;
        let mut flush_console = |output: &mut dyn Write| -> Result<(), String> {
            let batch: String = drain.call(()).map_err(|e| e.to_string())?;
            if !capture || batch.is_empty() || batch.len() > 14000 {
                return Ok(());
            }
            if window.elapsed() >= Duration::from_secs(1) {
                window = Instant::now();
                remaining = 24;
            }
            if remaining == 0 {
                return Ok(());
            }
            if let Ok(mut entries) = serde_json::from_str::<Vec<(String, String)>>(&format!("[{batch}]")) {
                entries.truncate(remaining);
                remaining -= entries.len();
                let header = serde_json::to_string(&entries).map_err(|e| e.to_string())?;
                write!(output, "@{header}\t")
                    .and_then(|_| output.flush())
                    .map_err(|e| e.to_string())?;
            }
            Ok(())
        };
        // Capture JSON helpers before evaluating plugin code. Keep one closure per instance.
        let wrapper = format!(
            r#"(function(){{"use strict";
          const parse=JSON.parse, stringify=JSON.stringify;
          const plugin=(function(){{ {script}
            return widget; }})();
          if(typeof plugin.render!=="function")throw Error("missing widget.render");
          return [plugin.bindingsOnly===true,
            raw=>plugin.prepare?(plugin.prepare(parse(raw)),null):stringify(plugin.render(parse(raw))),
            ()=>stringify(plugin.finish())];
        }})()"#
        );
        let module = ctx
            .eval::<rquickjs::Array, _>(wrapper)
            .map_err(|e| format!("loading widget: {e} {:?}", ctx.catch()));
        if module.is_err() {
            flush_console(&mut output)?;
        }
        let module = module?;
        let bindings_only: bool = module.get(0).map_err(|_| "invalid bindings flag")?;
        let render: Function = module.get(1).map_err(|_| "invalid render entry")?;
        let finish:Function=module.get(2).map_err(|_|"invalid finish entry")?;
        let mut scene = Scene::default();
        let mut last = String::new();
        let mut dependencies = allowed;
        let mut renderer = Renderer::default();
        if !local_render {
            if let Some(gpu) = package.get("gpuCatalog") { renderer.load_gpu(gpu)?; }
            if let Some(assets) = package.get("assets") { renderer.load_assets(assets)?; }
        }
        let mut snapshot = serde_json::Value::Null;
        let start = Instant::now();
        let mut uses_sample_time=false;
        let mut clock_override=None;
        while let Some(raw) = line(&mut input, 131072)? {
            if binary && raw.trim() == "repeat-patch" {
                patches.resend(&mut output).map_err(|e|e.to_string())?;
                continue;
            }
            let mut ms = clock_override.unwrap_or(start.elapsed().as_millis() as u64);
            if raw.trim() != "tick" {
                let mut request: Input = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
                if request.time.is_some_and(|v|v>9007199254740991) || request.sample_time.is_some_and(|v|v>9007199254740991) {return Err("invalid timestamp".into());}
                if v2 && request.time.is_some() {clock_override=request.time;ms=request.time.unwrap();}
                let pointer = v2 && match request.event.as_str(){
                    "enter"|"leave"|"press"|"focus"|"frame"|"pointerdown"|"pointerup"|"pointercancel"|"action"=>true,
                    "wheel"=>request.delta.is_some_and(|v|v!=0. && v.abs()<=4096.),
                    "key"=>matches!(request.key.as_deref(),Some("ArrowUp"|"ArrowDown"|"ArrowLeft"|"ArrowRight"|"Home"|"End"|"PageUp"|"PageDown")),
                    _=>false
                };
                if (!pointer && !matches!(
                    request.event.as_str(),
                    "mount" | "update" | "click" | "resize" | "resume"
                )) || !request.data.is_object()
                {
                    return Err("invalid event".into());
                }
                let mut execute = !bindings_only || request.event != "update";
                let message = if v2 {
                    filter(&mut request.data, allowed);
                    execute = request.settings.is_some() || request.theme.is_some() || request.event != "update" || (uses_sample_time && request.sample_time.is_some()) || fields::PROPERTIES.iter().any(|&(id, wire, _,_)| {
                        dependencies & (1 << (id - 1)) != 0 && snapshot.get(wire) != request.data.get(wire)
                    });
                    snapshot = request.data.clone();
                    serde_json::json!({"event":request.event,"width":request.width,"height":request.height,
                        "data":snapshot,"allowed":allowed,"target":request.target,
                        "game":request.game,"gameEdges":request.game_edges,"gameWork":request.game_work,"key":request.key,"delta":request.delta,"focus":request.focus,"time":ms,"sampleTime":request.sample_time.unwrap_or(ms),"storage":request.storage,"theme":request.theme,"settings":request.settings,"actionResults":request.action_results}).to_string()
                } else {raw};
                if execute {
                    deadline.set(Instant::now() + Duration::from_millis(30));
                    let result=(|| -> Result<String,String> {
                        let tree: Option<String> = render
                            .call((message,))
                            .map_err(|_| format!("render: {:?}", ctx.catch()))?;
                        if let Some(tree)=tree{return Ok(tree);}
                        let mut jobs=0;
                        while ctx.execute_pending_job(){jobs+=1;if jobs>128{return Err("too many promise jobs".into())}}
                        finish.call::<_,String>(()).map_err(|_|format!("flush: {:?}",ctx.catch()))
                    })();
                    flush_console(&mut output)?;
                    let tree=result?;
                    if v2 {
                        if tree.len()>35000 {return Err("commit too large".into())}
                        if local_render {
                            // The host validates the complete commit independently.
                            #[derive(Deserialize)]
                            struct Header { dependencies: u32, #[serde(default)] clock:bool }
                            let header: Header=serde_json::from_str(&tree).map_err(|e|e.to_string())?;
                            dependencies=header.dependencies & allowed;uses_sample_time=header.clock;
                            if binary { patches.send(&mut output,&tree).map_err(|e|e.to_string())?; }
                            else { writeln!(output,"{tree}").and_then(|_|output.flush()).map_err(|e|e.to_string())?; }
                            continue;
                        }
                        renderer.commit(&tree,request.width,request.height,ms)?;
                        dependencies=renderer.dependencies & allowed;uses_sample_time=renderer.clock;
                    } else {
                        scene.update(&tree, request.width, request.height, ms)?;
                    }
                }
                if !v2 {scene.bind(&request.data, ms)?;}else if !local_render {renderer.update_bindings(&request.data,ms)?;}
            }
            if local_render {
                if binary { patches.send(&mut output,"null").map_err(|e|e.to_string())?; }
                else { writeln!(output,"null").and_then(|_|output.flush()).map_err(|e|e.to_string())?; }
                continue;
            }
            let (active, ops) = if v2 {
                (renderer.sample(ms), renderer.ops.as_slice())
            } else { scene.frame(ms) };
            let encoded = serde_json::to_string(ops).map_err(|e| e.to_string())?;
            if encoded.len() > 60000 {
                return Err("too many draw bytes".into());
            }
            let paint=if v2 {format!(",{}",renderer.paint_metadata())} else {String::new()};
            let signature=format!("{encoded}{paint}");
            let body = if signature == last {
                "null"
            } else {
                last = signature;
                encoded.as_str()
            };
            let suffix=if v2 {format!(",{dependencies}")} else {String::new()};
            writeln!(output, "[{active},{body}{suffix}{paint}]")
                .and_then(|_| output.flush())
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    })
}
fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1)
    }
}
