mod vault;
mod checks;
mod backend;
#[cfg(test)]
mod integration_tests;
use std::sync::Arc;
use tauri::Manager;
pub fn run() {
    tauri::Builder::default().plugin(tauri_plugin_notification::init()).setup(|app| {
        let backend = Arc::new(backend::Backend::new().map_err(std::io::Error::other)?);
        backend.background(app.handle().clone()); app.manage(backend); Ok(())
    }).invoke_handler(tauri::generate_handler![backend::bridge]).run(tauri::generate_context!()).expect("Security Atlas could not start");
}
