document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("settings-form");
    const statusMsg = document.getElementById("save-status");

    // 1. Load preferences from LocalStorage (with default configuration fallback values)
    const loadSettings = () => {
        document.getElementById("unit-system").value = localStorage.getItem("indra_units") || "metric";
        document.getElementById("update-interval").value = localStorage.getItem("indra_interval") || "15";
        
        const pushAlerts = localStorage.getItem("indra_push") !== "false"; // Default true
        const alertSounds = localStorage.getItem("indra_sounds") === "true"; // Default false
        
        document.getElementById("push-alerts").checked = pushAlerts;
        document.getElementById("alert-sounds").checked = alertSounds;
    };

    // 2. Form submission handler to save config variables securely 
    form.addEventListener("submit", (e) => {
        e.preventDefault();

        const units = document.getElementById("unit-system").value;
        const interval = document.getElementById("update-interval").value;
        const push = document.getElementById("push-alerts").checked;
        const sounds = document.getElementById("alert-sounds").checked;

        // Persist preferences locally
        localStorage.setItem("indra_units", units);
        localStorage.setItem("indra_interval", interval);
        localStorage.setItem("indra_push", push);
        localStorage.setItem("indra_sounds", sounds);

        // Display visual save confirmation alert feedback
        statusMsg.innerText = "✓ Configuration saved successfully!";
        statusMsg.style.opacity = "1";

        setTimeout(() => {
            statusMsg.style.opacity = "0";
        }, 3000);
    });

    // Run initial configuration retrieval on load
    loadSettings();
});