fn main() {
    // The dev bridge and the tests don't need Tauri's build step.
    if std::env::var("CARGO_FEATURE_DESKTOP").is_ok() {
        tauri_build::build()
    }
}
