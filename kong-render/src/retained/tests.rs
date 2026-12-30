use super::*;
use serde_json::json;

#[test]
fn circle_summary_only_frame_is_valid_before_first_scene() {
    let mut renderer = Renderer::default();
    let commit = json!({"dependencies":0,"clock":false,"frameRate":0,
        "circle":{"value":"—","hint":"network","state":"unknown"},
        "actions":[]});
    renderer.commit(&commit.to_string(), 320., 180., 0).unwrap();
    assert!(!renderer.sample(0));
    assert!(renderer.ops.is_empty());
}

#[test]
fn node_effects_share_animated_geometry_clipping_and_hit_regions() {
    let mut r = Renderer::default();
    let commit = json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"stack"},[2],0],
        [2,{"type":"box","width":80,"height":40,"background":"#123456",
            "transform":{"x":10},"clipPath":[[0.,0.],[1.,0.],[0.,1.]],
            "animation":{"x":[10.,30.,10.],"rotate":[0.,90.,0.]},
            "timing":{"durationMs":1000,"repeat":1,"alternate":true,"easing":"linear"}},[],193]
    ],"remove":[]}});
    r.commit(&commit.to_string(), 240., 120., 0).unwrap();
    let layout = r.scene.layout.clone().unwrap();
    assert!(r.sample(500));
    assert_eq!(r.hits.len(), 1);
    assert!(r.hit_shapes[0].len() >= 3);
    assert!((r.visuals[0].matrix[0]).abs() < 0.0001);
    assert!(r.visuals[0].clip.is_some());
    assert_eq!(r.layouts, 1);
    assert!(!r.sample(2000));
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    let prior = r.ops.clone();
    let invalid = commit.to_string().replace("[0.0,1.0]", "[2.0,1.0]");
    assert!(r.commit(&invalid, 240., 120., 2500).is_err());
    r.sample(2500);
    assert_eq!(r.ops, prior);
}

#[test]
fn interrupted_keyframes_preserve_position_and_do_not_restart_on_unrelated_commits() {
    use crate::effects::{Animation, Timing, Track, Transform};
    let a: Animation = serde_json::from_value(json!({"x":100.})).unwrap();
    let b: Animation = serde_json::from_value(json!({"x":[0.,50.,0.]})).unwrap();
    let timing: Timing =
        serde_json::from_value(json!({"durationMs":1000,"easing":"linear"})).unwrap();
    let old = Track::retarget(None, a, timing.clone(), Transform::default(), 0);
    let next = Track::retarget(
        Some(&old),
        b.clone(),
        timing.clone(),
        Transform::default(),
        400,
    );
    assert_eq!(old.sample(400).0.x, next.sample(400).0.x);
    let same = Track::retarget(Some(&next), b, timing, Transform::default(), 600);
    assert_eq!(next.sample(700).0.x, same.sample(700).0.x);
    assert!(!same.sample(1400).1);
}

#[test]
fn fully_rounded_style_accepts_bounded_large_radius() {
    let mut r = Renderer::default();
    r.commit(
        r##"{"dependencies":0,"patch":{"root":1,"put":[[1,{"type":"box","radius":9999,"background":"#112233"},[],0]],"remove":[]}}"##,
        120.,
        80.,
        0,
    ).unwrap();
    r.sample(0);
    assert_eq!(r.ops[0].6, 9999.);
    assert!(r.commit(
        r##"{"dependencies":0,"patch":{"root":1,"put":[[1,{"type":"box","radius":10000,"background":"#112233"},[],0]],"remove":[]}}"##,
        120.,
        80.,
        1,
    ).is_err());
}

#[test]
fn absolute_layout_anchors_and_relative_offsets_preserve_flex_flow() {
    let mut r = Renderer::default();
    let batch = json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"column"},[2,3,4,5],0],
        [2,{"type":"text","text":"flow","height":30},[],1],
        [3,{"type":"text","text":"badge","position":"absolute","right":12,"top":8,"width":60,"height":24},[],1],
        [4,{"type":"text","text":"next","height":20,"left":4,"top":3},[],1],
        [5,{"type":"text","text":"stretch","position":"absolute","left":10,"right":20,"bottom":5,"height":18},[],1]
    ],"remove":[]}});
    r.commit(&batch.to_string(), 240., 120., 0).unwrap();
    r.sample(0);
    assert_eq!(
        (r.hits[1].x, r.hits[1].y, r.hits[1].w, r.hits[1].h),
        (168., 8., 60., 24.)
    );
    assert_eq!((r.hits[2].x, r.hits[2].y), (4., 33.));
    assert_eq!((r.hits[3].x, r.hits[3].y, r.hits[3].w), (10., 97., 210.));
    r.commit(r#"{"dependencies":0}"#, 300., 160., 1).unwrap();
    r.sample(1);
    assert_eq!((r.hits[1].x, r.hits[1].y), (228., 8.));
    assert_eq!((r.hits[3].y, r.hits[3].w), (137., 270.));
}

#[test]
fn stack_orders_sibling_subtrees_and_reuses_layout_when_order_changes() {
    let mut r = Renderer::default();
    let batch = json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"stack","clip":true},[2,3],0],
        [2,{"type":"text","text":"front","zIndex":2},[],1],
        [3,{"type":"text","text":"back","left":30,"top":20,"right":-30,"bottom":-20},[],1]
    ],"remove":[]}});
    r.commit(&batch.to_string(), 240., 120., 0).unwrap();
    let layout = r.scene.layout.clone().unwrap();
    r.sample(0);
    assert_eq!(
        r.ops.iter().map(|op| op.8.as_str()).collect::<Vec<_>>(),
        vec!["back", "front"]
    );
    assert_eq!(
        r.hits.iter().map(|h| h.target).collect::<Vec<_>>(),
        vec![3, 2]
    );
    assert_eq!(
        (r.hits[0].x, r.hits[0].y, r.hits[0].w, r.hits[0].h),
        (30., 20., 210., 100.)
    );
    assert_eq!((r.hits[1].w, r.hits[1].h), (240., 120.));
    let patch = json!({"dependencies":0,"patch":{"root":1,"put":[[2,{"type":"text","text":"front","zIndex":0},[],1]],"remove":[]}});
    r.commit(&patch.to_string(), 240., 120., 1).unwrap();
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    r.sample(1);
    assert_eq!(
        r.hits.iter().map(|h| h.target).collect::<Vec<_>>(),
        vec![2, 3]
    );
    assert_eq!(r.ops[1].8, "back");
}

#[test]
fn gradient_repaint_validates_atomically_and_clears_metadata() {
    let mut r = Renderer::default();
    let gradient = json!({"start":[0,0.5],"end":[1,0.5],"linear":true,"stops":[
        {"offset":0,"color":"#112233FF"},{"offset":1,"color":"#AABBCC80"}
    ]});
    let props = |g| json!({"type":"box","background":"#000000","gradient":g});
    let commit =
        |p| json!({"dependencies":0,"patch":{"root":1,"put":[[1,p,[],0]],"remove":[]}}).to_string();
    r.commit(&commit(props(gradient.clone())), 240., 120., 0)
        .unwrap();
    let layout = r.scene.layout.clone().unwrap();
    let allocation = r.scene.ops.as_ptr();
    let mut changed = gradient.clone();
    changed["stops"][1]["color"] = json!("#FF0000FF");
    r.commit(&commit(props(changed)), 240., 120., 1).unwrap();
    assert_eq!(r.scene.ops.as_ptr(), allocation);
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    assert_eq!(r.gradient(0).unwrap().stops[1].color, "#FF0000FF");
    for (path, value) in [
        (vec!["end"], json!([0, 0.5])),
        (vec!["start"], json!([-1, 0])),
        (vec!["stops"], json!([])),
        (
            vec!["stops"],
            json!([
                {"offset":0.8,"color":"#112233FF"},{"offset":0.2,"color":"#112233FF"}
            ]),
        ),
        (
            vec!["stops"],
            json!([
                {"offset":0,"color":"bad"},{"offset":1,"color":"#112233FF"}
            ]),
        ),
    ] {
        let mut bad = gradient.clone();
        bad[path[0]] = value;
        assert!(r.commit(&commit(props(bad)), 240., 120., 2).is_err());
        assert_eq!(r.gradient(0).unwrap().stops[1].color, "#FF0000FF");
    }
    r.commit(
        &commit(json!({"type":"box","background":"#778899"})),
        240.,
        120.,
        3,
    )
    .unwrap();
    assert!(r.gradient(0).is_none());
    assert_eq!(r.scene.ops[0].1, 0x778899);
    assert_eq!(r.scene.ops.as_ptr(), allocation);
    for p in [
        json!({"type":"box","left":4097}),
        json!({"type":"box","zIndex":1025}),
    ] {
        assert!(r.commit(&commit(p), 240., 120., 4).is_err());
        assert_eq!(r.scene.ops[0].1, 0x778899);
    }
}

fn initial() -> Renderer {
    let mut r = Renderer::default();
    let batch = json!({"dependencies":1,"patch":{"root":1,"put":[
        [1,{"type":"row"},[2,3],4],
        [2,{"type":"text","text":"A"},[],1],
        [3,{"type":"text","text":"B"},[],1]
    ],"remove":[]}});
    r.commit(&batch.to_string(), 240., 120., 0).unwrap();
    r
}

#[test]
fn patch_shares_unchanged_nodes_and_reuses_layout() {
    let mut r = initial();
    let first = r.tree.nodes[&2].clone();
    let old = r.scene.layout.clone().unwrap();
    let patch = json!({"dependencies":3,"patch":{"root":1,"put":[
        [3,{"type":"text","text":"C","color":"#00ccff"},[],5]
    ],"remove":[]}});
    r.commit(&patch.to_string(), 240., 120., 1).unwrap();
    assert!(Rc::ptr_eq(&first, &r.tree.nodes[&2]));
    assert!(Rc::ptr_eq(&old, r.scene.layout.as_ref().unwrap()));
    assert!(!r.sample(1));
    assert_eq!(r.ops[1].8, "C");
    assert_eq!(r.hits[2].events, 5);
    r.commit(r#"{"dependencies":3}"#, 320., 160., 2).unwrap();
    assert!(!r.sample(2));
    assert_eq!(r.hits[2].x, 160.);
    assert_eq!(r.hits[2].w, 160.);
    assert_eq!(r.hits[2].h, 160.);
}

#[test]
fn reject_whole_batch_preserving_scene_and_subscriptions() {
    let mut r = initial();
    r.sample(0);
    let old = r.ops.clone();
    let hits = r.hits.clone();
    for (children, remove) in [
        (vec![2, 1], vec![]),
        (vec![2, 9], vec![]),
        (vec![2, 2], vec![]),
        (vec![2], vec![]),
        (vec![2, 3], vec![3]),
        (vec![2, 3], vec![8]),
        (vec![2, 3], vec![2]),
    ] {
        let patch = json!({"dependencies":7,"patch":{"root":1,"put":[
            [2,{"type":"text","text":"changed"},[],0],
            [1,{"type":"row"},children,0]
        ],"remove":remove}});
        assert!(r.commit(&patch.to_string(), 240., 120., 1).is_err());
    }
    for props in [
        json!({"type":"text","width":2049}),
        json!({"type":"text","color":"bad"}),
        json!({"type":"text","children":[]}),
        json!({"type":"ring"}),
    ] {
        let patch = json!({"dependencies":7,"patch":{"root":1,"put":[[2,props,[],1]],"remove":[]}});
        assert!(r.commit(&patch.to_string(), 240., 120., 1).is_err());
    }
    assert!(!r.sample(1));
    assert_eq!(r.ops, old);
    assert_eq!(r.hits, hits);
    assert_eq!(r.dependencies, 1);
    let patch =
        json!({"dependencies":0,"patch":{"root":1,"put":[[1,{"type":"row"},[3],4]],"remove":[2]}});
    r.commit(&patch.to_string(), 240., 120., 2).unwrap();
    r.sample(2);
    assert_eq!(r.ops.len(), 1);
    assert_eq!(r.ops[0].8, "B");
    assert_eq!(r.hits[1].target, 3);
}

#[test]
fn value_patch_preserves_unrelated_commands_and_offsets_gauge_tracks() {
    let mut r = initial();
    let patch = |value, color| {
        json!({"dependencies":1,"patch":{"root":1,"remove":[],"put":[
        [3,{"type":"ring","background":"#112233","color":color,"id":"cpu","value":value,"durationMs":400},[],1]
    ]}}).to_string()
    };
    r.commit(&patch(10, "#ffffff"), 240., 120., 0).unwrap();
    let allocation = r.scene.ops.as_ptr();
    r.commit(&patch(90, "#112255"), 240., 120., 1).unwrap();
    assert_eq!(allocation, r.scene.ops.as_ptr());
    assert_eq!(r.scene.tracks["cpu"].0, 2);
    assert!(r.sample(200));
    assert_eq!(r.ops[0].8, "A");
    assert_eq!(r.ops[1].1, 0x112233);
    assert_eq!(r.ops[2].1, 0x112255);
    assert!(r.ops[2].7 > 0.1 && r.ops[2].7 < 0.9);
    assert!(!r.sample(401));
    assert_eq!(r.ops[2].7, 0.9);
    let bad = json!({"dependencies":0,"patch":{"root":1,"remove":[],"put":[
        [2,{"type":"text","text":"changed"},[],1],
        [3,{"type":"ring","background":"#112233","color":"invalid","id":"cpu","value":22},[],1]
    ]}});
    assert!(r.commit(&bad.to_string(), 240., 120., 402).is_err());
    r.sample(403);
    assert_eq!(r.ops[0].8, "A");
    assert_eq!(r.ops[2].7, 0.9);
}

#[test]
fn text_style_updates_keep_layout_and_clear_old_options() {
    let mut r = initial();
    let layout = r.scene.layout.clone().unwrap();
    let patch = |props| {
        json!({"dependencies":1,"patch":{"root":1,"remove":[],"put":[[3,props,[],1]]}}).to_string()
    };
    let styled = patch(
        json!({"type":"text","text":"Right","typography":{"weight":"bold","align":"end","truncate":true}}),
    );
    r.commit(&styled, 240., 120., 1).unwrap();
    assert_eq!(r.typography(1).weight as u32, 700);
    assert_eq!(r.typography(1).align as u32, 2);
    assert!(r.typography(1).truncate);
    assert!(!r.typography(0).truncate);
    for bad in [
        json!({"type":"text","typography":{"align":"unknown"}}),
        json!({"type":"text","typography":{"weight":777}}),
        json!({"type":"text","typography":{"truncate":1}}),
        json!({"type":"box","typography":{}}),
        json!({"type":"text","typography":{"wrap":true,"clamp":9}}),
        json!({"type":"text","typography":{"wrap":true,"truncate":true}}),
        json!({"type":"text","typography":{"clamp":2}}),
        json!({"type":"text","text":"first\nsecond","typography":{"fit":true}}),
    ] {
        assert!(r.commit(&patch(bad), 240., 120., 2).is_err());
        assert!(r.typography(1).truncate);
    }
    r.commit(&patch(json!({"type":"text","text":"Plain"})), 240., 120., 3)
        .unwrap();
    assert_eq!(r.typography(1).weight as u32, 600);
    assert_eq!(r.typography(1).align as u32, 1);
    assert!(!r.typography(1).truncate);
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
}

#[test]
#[cfg(windows)]
fn intrinsic_label_reflows_sibling_only_for_measurement_changes() {
    let mut r = initial();
    let change = |text: &str, size: u8, color: &str| {
        json!({"dependencies":1,"patch":{"root":1,"remove":[],
        "put":[[2,{"type":"text","typography":{"fit":true},"padding":4,"text":text,"size":size,"color":color},[],1]]
    }}).to_string()
    };
    let paint = |r: &mut Renderer, text: &str, size, color: &str| {
        r.commit(&change(text, size, color), 240., 120., 3).unwrap();
        r.sample(3);
        assert_eq!(r.hits[2].x, r.ops[0].4 + 8.);
        assert_eq!(r.ops[0].2, 4.);
        assert_eq!(r.ops[0].3, 4.);
        r.hits[2].x
    };
    let a = paint(&mut r, "CPU", 14, "#ffffff");
    let layout = r.scene.layout.clone().unwrap();
    assert_eq!(paint(&mut r, "CPU", 14, "#567890"), a);
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    let b = paint(&mut r, "CPU 使用率", 14, "#567890");
    assert!(b > a);
    assert!(!Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    assert!(paint(&mut r, "CPU 使用率", 20, "#567890") > b);
}

#[test]
#[cfg(windows)]
fn wrapping_moves_following_target_and_respects_line_limit() {
    let mut r = Renderer::default();
    let text = "SystemLoadSystemLoadSystemLoadSystemLoadSystemLoad";
    let batch = |clamp| {
        json!({"dependencies":1,"patch":{"root":1,"remove":[],"put":[
            [1,{"type":"column","gap":6},[2,3],0],
            [2,{"type":"text","text":text,"typography":{"wrap":true,"clamp":clamp}},[],0],
            [3,{"type":"text","text":"Next"},[],1]
        ]}})
        .to_string()
    };
    r.commit(&batch(0), 320., 320., 1).unwrap();
    r.sample(1);
    let wide = r.hits[0].y;
    r.commit(r#"{"dependencies":1}"#, 96., 320., 2).unwrap();
    r.sample(2);
    let narrow = r.hits[0].y;
    assert!(narrow > wide);
    assert_eq!(narrow, r.ops[0].5 + 6.);
    r.commit(&batch(2), 96., 320., 3).unwrap();
    r.sample(3);
    assert!(r.hits[0].y < narrow);
    assert_eq!(r.hits[0].y, r.ops[0].5 + 6.);
}

#[test]
fn scrolling_clamps_offsets_and_reuses_layout_for_visible_targets() {
    let mut r = Renderer::default();
    let patch = |offset, events| {
        json!({"dependencies":0,"patch":{"root":1,"remove":[],"put":[
            [1,{"type":"column","scrollY":offset},[2,3,4],events],
            [2,{"type":"text","height":40,"text":"A"},[],17],
            [3,{"type":"text","height":40,"text":"B"},[],17],
            [4,{"type":"text","height":40,"text":"C"},[],17]
        ]}})
        .to_string()
    };
    r.commit(&patch(0, 63), 120., 60., 0).unwrap();
    r.sample(0);
    let layout = r.scene.layout.clone().unwrap();
    assert_eq!(r.hits.len(), 3);
    assert_eq!((r.hits[2].target, r.hits[2].h), (3, 20.));
    for (offset, y) in [(40, 0.), (65536, -20.)] {
        r.commit(&patch(offset, 63), 120., 60., 1).unwrap();
        r.sample(1);
        assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
        assert_eq!(r.ops[1].3, y);
        assert_eq!(r.hits.len(), 3);
        assert_eq!(
            (r.hits[1].target, r.hits[1].y, r.hits[1].h),
            (3, 0., 40. + y)
        );
        assert_eq!((r.hits[2].target, r.hits[2].h), (4, 20. - y));
        assert_eq!(
            r.clips,
            vec![
                Some(Clip {
                    x: 0.,
                    y: 0.,
                    w: 120.,
                    h: 60.
                });
                3
            ]
        );
    }
    let old = (r.ops.clone(), r.hits.clone(), r.clips.clone());
    for bad in [
        patch(-1, 8),
        patch(65537, 8),
        patch(0, 256),
        patch(0, 8).replace("\"height\":40", "\"scrollY\":1"),
    ] {
        assert!(r.commit(&bad, 120., 60., 2).is_err());
        r.sample(2);
        assert_eq!((&r.ops, &r.hits, &r.clips), (&old.0, &old.1, &old.2));
    }
}

#[test]
fn nested_clips_intersect_and_scale_with_hits_and_paint() {
    let mut r = Renderer::default();
    let batch = json!({"dependencies":0,"scale":{"target":1,"stiffness":280,"damping":24},
        "patch":{"root":1,"put":[
        [1,{"type":"column","clip":true,"padding":10},[2],0],
        [2,{"type":"column","clip":true,"width":140,"height":100,"noShrink":true},[3],0],
        [3,{"type":"text","text":"A","width":160,"height":120,"noShrink":true},[],17]
    ],"remove":[]}});
    r.commit(&batch.to_string(), 120., 80., 0).unwrap();
    r.sample(0);
    assert_eq!(
        r.clips[0],
        Some(Clip {
            x: 10.,
            y: 10.,
            w: 110.,
            h: 70.
        })
    );
    let change = json!({"dependencies":0,"scale":{"target":0.5,"stiffness":280,"damping":24}});
    r.commit(&change.to_string(), 120., 80., 1).unwrap();
    r.sample(3000);
    let clip = r.clips[0].unwrap();
    assert_eq!(
        clip,
        Clip {
            x: 35.,
            y: 25.,
            w: 55.,
            h: 35.
        }
    );
    assert_eq!((r.ops[0].2, r.ops[0].3), (clip.x, clip.y));
    let hit = r.hits[0];
    assert_eq!(
        (hit.x, hit.y, hit.w, hit.h),
        (clip.x, clip.y, clip.w, clip.h)
    );
}

#[test]
fn animation_moves_hit_targets_and_paint_together_without_new_commits() {
    let mut r = initial();
    for target in [1., 0.7] {
        let change =
            json!({"dependencies":1,"scale":{"target":target,"stiffness":280,"damping":24}});
        r.commit(&change.to_string(), 240., 120., 10).unwrap();
    }
    assert!(r.sample(100));
    let hit = r.hits[1];
    assert!(hit.x > 0.);
    assert_eq!(
        (hit.x, hit.y, hit.w, hit.h),
        (r.ops[0].2, r.ops[0].3, r.ops[0].4, r.ops[0].5)
    );
    assert!(!r.sample(3000));
    assert_eq!(r.hits[1].w, 84.);
}

#[test]
fn grid_tracks_spans_and_invalid_placement() {
    let mut r = Renderer::default();
    let mut batch = json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"grid","gap":10,"grid":{"columns":["1fr","2fr"],"rows":[30,"1fr"]}},[2,3,4],0],
        [2,{"type":"text","text":"header","cell":{"columnSpan":2}},[],1],
        [3,{"type":"text","text":"left"},[],1],
        [4,{"type":"text","text":"right"},[],1]
    ],"remove":[]}});
    r.commit(&batch.to_string(), 310., 140., 0).unwrap();
    r.sample(0);
    assert_eq!((r.hits[0].w, r.hits[0].h), (310., 30.));
    assert_eq!(
        (r.hits[1].x, r.hits[1].y, r.hits[1].w, r.hits[1].h),
        (0., 40., 100., 100.)
    );
    assert_eq!((r.hits[2].x, r.hits[2].w), (110., 200.));
    let layout = r.scene.layout.clone().unwrap();
    let paint = json!({"dependencies":0,"patch":{"root":1,"put":[[3,{"type":"text","text":"updated"},[],1]],"remove":[]}});
    r.commit(&paint.to_string(), 310., 140., 1).unwrap();
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    batch["patch"]["put"][0][1]["grid"]["columns"] = json!([80, "1fr"]);
    r.commit(&batch.to_string(), 310., 140., 2).unwrap();
    r.sample(2);
    assert_eq!((r.hits[1].w, r.hits[2].x, r.hits[2].w), (80., 90., 220.));
    let prior = r.ops.clone();
    for grid in [
        json!({"columns":[]}),
        json!({"columns":["0fr"]}),
        json!({"columns":[-1]}),
        json!({"columns":["1e2fr"]}),
    ] {
        batch["patch"]["put"][0][1]["grid"] = grid;
        assert!(r.commit(&batch.to_string(), 310., 140., 3).is_err());
        r.sample(3);
        assert_eq!(r.ops, prior);
    }
    batch["patch"]["put"][0][1]["grid"] = json!({"columns":["1fr","1fr"]});
    for cell in [
        json!({"columnStart":0}),
        json!({"columnStart":3}),
        json!({"columnStart":2,"columnSpan":2}),
        json!({"rowStart":17}),
        json!({"rowSpan":0}),
    ] {
        batch["patch"]["put"][1][1]["cell"] = cell;
        assert!(r.commit(&batch.to_string(), 310., 140., 3).is_err());
        r.sample(3);
        assert_eq!(r.ops, prior);
    }
    batch["patch"]["put"][0][1] = json!({"type":"column"});
    batch["patch"]["put"][1][1]["cell"] = json!({"columnSpan":1});
    assert!(r.commit(&batch.to_string(), 310., 140., 3).is_err());
}
#[test]
fn image_repaint_reuses_layout_and_missing_assets_preserve_scene() {
    let mut r = Renderer::default();
    r.assets.insert("assets/test.png".into());
    let mut batch = json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"image","image":{"src":"assets/test.png"}},[],1]
    ],"remove":[]}});
    r.commit(&batch.to_string(), 120., 80., 0).unwrap();
    r.sample(0);
    assert_eq!((r.ops[0].0, r.ops[0].1, r.ops[0].7), (5, 1, 1.));
    let layout = r.scene.layout.clone().unwrap();
    batch["patch"]["put"][0][1]["image"] =
        json!({"src":"assets/test.png","fit":"contain","opacity":0.5});
    r.commit(&batch.to_string(), 120., 80., 1).unwrap();
    r.sample(1);
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    assert_eq!((r.ops[0].1, r.ops[0].7), (0, 0.5));
    let prior = r.ops.clone();
    for image in [
        json!({"src":"assets/missing.png"}),
        json!({"src":"C:/private.png"}),
        json!({"src":"assets/test.png","opacity":1.1}),
    ] {
        batch["patch"]["put"][0][1]["image"] = image;
        assert!(r.commit(&batch.to_string(), 120., 80., 2).is_err());
        r.sample(2);
        assert_eq!(r.ops, prior);
    }
}

#[test]
fn canvas_repaint_reuses_geometry_and_rejects_invalid_paint_atomically() {
    let drawing = json!({"viewBox":[100,100],"shapes":[{"paths":[[0,0,100,0,100,100]],"closed":[true],"width":0,"color":"#ff000080","clips":[]}]});
    let mut r = Renderer::default();
    let mut batch = json!({"dependencies":0,"frameRate":30,"patch":{"root":1,"put":[[1,{"type":"canvas","drawing":drawing},[],1]],"remove":[]}});
    r.commit(&batch.to_string(), 120., 120., 0).unwrap();
    r.sample(0);
    assert_eq!((r.ops[0].0, r.frame_rate), (6, 30));
    let layout = r.scene.layout.clone().unwrap();
    batch["patch"]["put"][0][1]["drawing"]["shapes"][0]["color"] = json!("#00ff00ff");
    r.commit(&batch.to_string(), 120., 120., 1).unwrap();
    r.sample(1);
    assert!(Rc::ptr_eq(&layout, r.scene.layout.as_ref().unwrap()));
    let good = r.ops.clone();
    batch["patch"]["put"][0][1]["drawing"]["shapes"][0]["paths"] = json!([[0, 1, 2]]);
    assert!(r.commit(&batch.to_string(), 120., 120., 2).is_err());
    r.sample(2);
    assert_eq!(r.ops, good);
    // Test the rate boundary on valid geometry, independently of the bad path above.
    batch["patch"] = json!(null);
    batch["frameRate"] = json!(144);
    r.commit(&batch.to_string(), 120., 120., 2).unwrap();
    assert_eq!(r.frame_rate, 144);
    batch["frameRate"] = json!(145);
    assert!(r.commit(&batch.to_string(), 120., 120., 2).is_err());
}

#[test]
fn particle_layer_is_bounded_and_requires_a_valid_fallback() {
    let mut r = Renderer::default();
    let mut p = json!({"preset":"winterTree.v1","seed":2412,"count":41936,"snowCount":1070,
        "rotationSpeed":0.094,"yaw":0,"tilt":0.062,"burstId":0,"paused":false,
        "intensity":1,"fallbackImage":"assets/tree.png"});
    let commit = |p: &Value| {
        json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"particles","particles":p},[],1]],"remove":[]}})
        .to_string()
    };
    assert!(r.commit(&commit(&p), 560., 448., 0).is_err());
    r.assets.insert("assets/tree.png".into());
    r.commit(&commit(&p), 560., 448., 0).unwrap();
    assert!(!r.sample(1));
    assert_eq!(r.ops[0].0, 7);
    p["count"] = json!(u32::MAX);
    assert!(r.commit(&commit(&p), 560., 448., 1).is_err());
    p["count"] = json!(10);
    p["preset"] = json!("unknown");
    assert!(r.commit(&commit(&p), 560., 448., 1).is_err());
}

#[test]
fn gpu_scene_uses_small_validated_patches_and_preserves_last_good_frame() {
    let mut r = Renderer::default();
    let mut layer = json!({"source":"main","fallbackImage":"assets/still.png","fps":60,"pointer":true,
        "uniforms":{"amount":0},"transitions":{"amount":{"durationMs":800}}});
    let commit = |p: &Value| {
        json!({"dependencies":0,"patch":{"root":1,"put":[
        [1,{"type":"gpuScene","gpuScene":p},[],1]],"remove":[]}})
        .to_string()
    };
    assert!(r.commit(&commit(&layer), 320., 400., 0).is_err());
    r.load_gpu(&json!({"main":{"amount":{"min":0,"max":1,"default":0}}}))
        .unwrap();
    assert!(r.commit(&commit(&layer), 320., 400., 0).is_err());
    r.assets.insert("assets/still.png".into());
    r.commit(&commit(&layer), 320., 400., 0).unwrap();
    assert!(!r.sample(0));
    assert_eq!(r.ops[0].0, 8);
    let layouts = r.layouts;
    layer["uniforms"]["amount"] = json!(1);
    r.commit(&commit(&layer), 320., 400., 1).unwrap();
    r.sample(1);
    assert_eq!(r.layouts, layouts);
    let good = r.ops.clone();
    assert!(good[0].8.len() < 4096);
    for (key, value) in [
        ("source", json!("other")),
        ("fps", json!(61)),
        ("uniforms", json!({"amount":-1})),
        ("transitions", json!({"amount":{"durationMs":10001}})),
    ] {
        let mut bad = layer.clone();
        bad[key] = value;
        assert!(r.commit(&commit(&bad), 320., 400., 2).is_err());
        r.sample(2);
        assert_eq!(r.ops, good);
    }
    let two = json!({"dependencies":0,"patch":{"root":2,"put":[[2,{"type":"stack"},[1,3],0],
        [3,{"type":"gpuScene","gpuScene":layer},[],1]],"remove":[]}});
    assert!(r.commit(&two.to_string(), 320., 400., 3).is_err());
}

#[test]
fn web_scene_descriptor_is_bounded_and_requires_packaged_fallback() {
    let mut r = Renderer::default();
    let mut layer = json!({"source":"web/index.html","fallbackImage":"assets/still.png","fps":30,
        "input":{"pointer":true,"wheel":false},"uniforms":{"rotation":0.5}});
    let commit = |p: &Value| {
        json!({"dependencies":0,"frameRate":30,"patch":{"root":1,"put":[
        [1,{"type":"webScene","webScene":p,"radius":24},[],1]],"remove":[]}})
        .to_string()
    };
    assert!(r.commit(&commit(&layer), 320., 240., 0).is_err());
    r.assets.insert("assets/still.png".into());
    r.commit(&commit(&layer), 320., 240., 0).unwrap();
    r.sample(0);
    assert_eq!(r.ops[0].0, 9);
    assert_eq!(r.ops[0].6, 24.);
    for (key, value) in [
        ("source", json!("web/../escape.html")),
        ("fps", json!(61)),
        (
            "input",
            json!({"pointer":true,"wheel":true,"dragHeight":97}),
        ),
        ("uniforms", json!({"bad-name":1})),
        ("fallbackImage", json!("assets/missing.jpg")),
    ] {
        let mut bad = layer.clone();
        bad[key] = value;
        assert!(r.commit(&commit(&bad), 320., 240., 1).is_err());
    }
    layer["uniforms"] = json!({});
    layer["input"]["dragHeight"] = json!(64);
    assert!(r.commit(&commit(&layer), 320., 240., 2).is_ok());
    layer["uniforms"] = json!({"volumes":"a".repeat(4096)});
    assert!(r.commit(&commit(&layer), 320., 240., 3).is_ok());
    layer["uniforms"] = json!({"volumes":"a".repeat(4097)});
    assert!(r.commit(&commit(&layer), 320., 240., 4).is_err());
}
