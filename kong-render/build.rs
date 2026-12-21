fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let ui = "../native-rebuild/platform/windows/widget_ui";
    for file in ["widget_text_layout.h", "widget_canvas.h", "ui_font.h"] {
        println!("cargo:rerun-if-changed={ui}/{file}");
    }
    println!("cargo:rerun-if-changed=src/measure.cpp");
    cc::Build::new()
        .cpp(true)
        .std("c++17")
        .define("NOMINMAX", None)
        .flag_if_supported("/utf-8")
        .flag_if_supported("/EHsc")
        .include(ui)
        .file("src/measure.cpp")
        .compile("kong_measure");
    println!("cargo:rustc-link-lib=dwrite");
    println!("cargo:rustc-link-lib=gdi32");
}
