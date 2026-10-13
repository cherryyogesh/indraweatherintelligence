document.addEventListener("DOMContentLoaded", () => {
    // Coordinates targeting Visakhapatnam center
    const vizagCoords = [17.6868, 83.2185];
    const defaultZoom = 12;

    // 1. Initialize Map inside the container
    // Uses a dark-matter cartographic tile layer to blend with the INDRA Dark UI theme
    const map = L.map('weather-map').setView(vizagCoords, defaultZoom);

    // 2. Base layer configuration (CartoDB Dark Matter tiles)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: 'abcd',
        maxZoom: 20
    }).addTo(map);

    // 3. Simulated Active Radar Overlay (Translucent indicator zone)
    // Marks recent high precipitation activity detected near Gajuwaka/Industrial area
    const radarZone = L.circle([17.6896, 83.1324], {
        color: '#ff4a5a',
        fillColor: '#ff4a5a',
        fillOpacity: 0.25,
        radius: 4000 // 4 km coverage radius
    }).addTo(map);
    radarZone.bindPopup("<b>⚠️ Radar Warning Zone</b><br>Heavy localized cell detected.");

    // Regular weather checkpoint marker
    const mainMarker = L.marker(vizagCoords).addTo(map);
    mainMarker.bindPopup("<b>Visakhapatnam Station</b><br>Current Status: Monitored Clear.");

    // 4. Handle UI Toolbar Recenter Event Trigger
    const recenterBtn = document.getElementById("btn-recenter");
    recenterBtn.addEventListener("click", () => {
        map.setView(vizagCoords, defaultZoom);
    });
});