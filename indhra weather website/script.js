/* ===========================================
   INDRA Weather Dashboard
=========================================== */

// Loader
window.addEventListener("load", () => {
    const loader = document.getElementById("loader");
    setTimeout(() => {
        loader.style.opacity = "0";
        loader.style.visibility = "hidden";
    }, 1200);
});

/*==========================================
LIVE DATE & TIME
==========================================*/
function updateClock() {
    const now = new Date();
    const dateOptions = {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    };
    document.getElementById("currentDate").innerHTML = now.toLocaleDateString("en-US", dateOptions);
    document.getElementById("currentTime").innerHTML = now.toLocaleTimeString();
}
setInterval(updateClock, 1000);
updateClock();

/*==========================================
Dark Mode
==========================================*/
const themeBtn = document.getElementById("themeBtn");
themeBtn.addEventListener("click", () => {
    document.body.classList.toggle("dark");
});

/*==========================================
INTELLIGENT CITY SEARCH ENGINE
==========================================*/

// Dataset mapping for specific explicit targets
const cityDatabase = {
    "london": {
        city: "London", temp: "16°C", desc: "Light Drizzle", icon: "09d",
        humidity: "88%", wind: "22 km/h", pressure: "1008 hPa", visibility: "6 km",
        uv: "2.1", rainChance: "80%", sunrise: "5:01 AM", sunset: "9:15 PM",
        aqi: "28", aqiStatus: "GOOD", pm25: "8 µg/m³", pm10: "14 µg/m³", ozone: "35", co: "0.3 ppm",
        alerts: { flood: "Watch", thunder: "Normal", cyclone: "No Threat", heat: "Normal" },
        alertClasses: { flood: "orange", thunder: "green", cyclone: "blue", heat: "green" },
        tempData: [14, 15, 16, 16, 15, 14, 13], rainData: [4, 8, 12, 3, 1, 0, 2]
    },
    "new york": {
        city: "New York", temp: "24°C", desc: "Heavy Thunderstorm", icon: "11d",
        humidity: "82%", wind: "31 km/h", pressure: "1005 hPa", visibility: "4 km",
        uv: "1.5", rainChance: "95%", sunrise: "5:28 AM", sunset: "8:30 PM",
        aqi: "65", aqiStatus: "MODERATE", pm25: "14 µg/m³", pm10: "25 µg/m³", ozone: "61", co: "0.6 ppm",
        alerts: { flood: "Warning", thunder: "Warning", cyclone: "No Threat", heat: "Normal" },
        alertClasses: { flood: "red", thunder: "red", cyclone: "blue", heat: "green" },
        tempData: [26, 25, 24, 22, 24, 26, 27], rainData: [15, 22, 35, 8, 2, 0, 0]
    },
    "tokyo": {
        city: "Tokyo", temp: "32°C", desc: "Clear Sky", icon: "01d",
        humidity: "55%", wind: "10 km/h", pressure: "1016 hPa", visibility: "10 km",
        uv: "9.0", rainChance: "5%", sunrise: "4:40 AM", sunset: "7:00 PM",
        aqi: "35", aqiStatus: "GOOD", pm25: "9 µg/m³", pm10: "18 µg/m³", ozone: "44", co: "0.4 ppm",
        alerts: { flood: "Normal", thunder: "Normal", cyclone: "Watch", heat: "Warning" },
        alertClasses: { flood: "green", thunder: "green", cyclone: "orange", heat: "red" },
        tempData: [31, 32, 33, 32, 34, 35, 32], rainData: [0, 0, 0, 1, 0, 5, 12]
    }
};

const searchInput = document.getElementById("citySearchInput");
const searchBtn = document.getElementById("citySearchBtn");

function executeCitySearch() {
    const rawInput = searchInput.value.trim();
    const cleanQuery = rawInput.toLowerCase();

    if (!cleanQuery) {
        alert("Please enter a city name.");
        return;
    }

    // Dynamic data fallback generation if city isn't typed inside mock dictionary
    const data = cityDatabase[cleanQuery] || generateDynamicCityData(rawInput);
    updateDashboardUI(data);
}

function updateDashboardUI(data) {
    // 1. Core Weather Card Panel UI
    document.querySelector('[data-weather="city"]').textContent = data.city;
    document.querySelector('[data-weather="temp"]').textContent = data.temp;
    document.querySelector('[data-weather="desc"]').textContent = data.desc;
    document.querySelector('[data-weather="icon"]').src = `https://openweathermap.org/img/wn/${data.icon}@2x.png`;
    
    document.querySelector('[data-weather="humidity"]').textContent = data.humidity;
    document.querySelector('[data-weather="wind"]').textContent = data.wind;
    document.querySelector('[data-weather="pressure"]').textContent = data.pressure;
    document.querySelector('[data-weather="visibility"]').textContent = data.visibility;

    // 2. Highlights Node Targets Updates
    const overviewCards = document.querySelectorAll(".overview-card");
    if(overviewCards.length >= 6) {
        overviewCards[0].querySelector("h2").textContent = data.uv;
        overviewCards[1].querySelector("h2").textContent = data.humidity;
        overviewCards[2].querySelector("h2").textContent = data.rainChance;
        overviewCards[3].querySelector("h2").textContent = data.wind;
        overviewCards[4].querySelector("h2").textContent = data.sunrise;
        overviewCards[5].querySelector("h2").textContent = data.sunset;
    }

    // 3. Air Quality UI Updates
    const aqiScoreBox = document.querySelector(".aqi-score");
    aqiScoreBox.querySelector("h1").textContent = data.aqi;
    aqiScoreBox.querySelector("span").textContent = data.aqiStatus;
    
    if (parseInt(data.aqi) > 50) {
        aqiScoreBox.style.background = "linear-gradient(135deg, #f59e0b, #d97706)";
    } else {
        aqiScoreBox.style.background = "linear-gradient(135deg, #22c55e, #16a34a)";
    }

    const aqiDetails = document.querySelectorAll(".aqi-details p");
    if(aqiDetails.length >= 4) {
        aqiDetails[0].textContent = data.pm25;
        aqiDetails[1].textContent = data.pm10;
        aqiDetails[2].textContent = data.ozone;
        aqiDetails[3].textContent = data.co;
    }

    // 4. Disaster Indicators Sync
    const alertCards = document.querySelectorAll(".alert-card");
    const threatTypes = ['flood', 'thunder', 'cyclone', 'heat'];
    alertCards.forEach((card, idx) => {
        const type = threatTypes[idx];
        card.className = `alert-card ${data.alertClasses[type]}`;
        card.querySelector("p").textContent = data.alerts[type];
    });

    // 5. Chart Data Pipeline Update updates
    updateChartInstances(data.tempData, data.rainData);
}

function generateDynamicCityData(cityName) {
    const formattedName = cityName.charAt(0).toUpperCase() + cityName.slice(1);
    const randTemp = Math.floor(Math.random() * (35 - 12) + 12);
    const randAQI = Math.floor(Math.random() * 85 + 15);
    
    return {
        city: formattedName,
        temp: `${randTemp}°C`,
        desc: randTemp > 26 ? "Scattered Clouds" : "Overcast Conditions",
        icon: randTemp > 26 ? "02d" : "04d",
        humidity: `${Math.floor(Math.random() * 30 + 55)}%`,
        wind: `${Math.floor(Math.random() * 20 + 5)} km/h`,
        pressure: "1011 hPa",
        visibility: "9 km",
        uv: (Math.random() * 7 + 2).toFixed(1),
        rainChance: `${Math.floor(Math.random() * 90)}%`,
        sunrise: "5:40 AM",
        sunset: "6:55 PM",
        aqi: randAQI,
        aqiStatus: randAQI > 50 ? "MODERATE" : "GOOD",
        pm25: `${Math.floor(randAQI/3.2)} µg/m³`,
        pm10: `${Math.floor(randAQI/1.6)} µg/m³`,
        ozone: `${Math.floor(Math.random() * 25 + 35)}`,
        co: "0.4 ppm",
        alerts: { flood: "Normal", thunder: "Watch", cyclone: "No Threat", heat: randTemp > 33 ? "Watch" : "Normal" },
        alertClasses: { flood: "green", thunder: "orange", cyclone: "blue", heat: randTemp > 33 ? "orange" : "green" },
        tempData: Array.from({length: 7}, () => Math.floor(Math.random() * (34 - 18) + 18)),
        rainData: Array.from({length: 7}, () => Math.floor(Math.random() * 20))
    };
}

function updateChartInstances(newTemp, newRain) {
    const tempChartInstance = Chart.getChart("tempChart");
    const rainChartInstance = Chart.getChart("rainChart");

    if (tempChartInstance) {
        tempChartInstance.data.datasets[0].data = newTemp;
        tempChartInstance.update();
    }
    if (rainChartInstance) {
        rainChartInstance.data.datasets[0].data = newRain;
        rainChartInstance.update();
    }
}

searchBtn.addEventListener("click", executeCitySearch);
searchInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") executeCitySearch();
});

/*==========================================
Temperature Chart Initialization
==========================================*/
const ctx = document.getElementById("tempChart");
if (ctx) {
    new Chart(ctx, {
        type: "line",
        data: {
            labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
            datasets: [{
                label: "Temperature",
                data: [30, 32, 28, 31, 29, 33, 30],
                borderColor: "#00c6ff",
                backgroundColor: "rgba(0,198,255,.2)",
                fill: true,
                tension: .4
            }]
        },
        options: {
            responsive: true,
            plugins: { legend: { labels: { color: "white" } } },
            scales: {
                x: { ticks: { color: "white" } },
                y: { ticks: { color: "white" } }
            }
        }
    });
}

/*==========================================
Rain Chart Initialization
==========================================*/
const rain = document.getElementById("rainChart");
if (rain) {
    new Chart(rain, {
        type: "bar",
        data: {
            labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
            datasets: [{
                label: "Rainfall",
                data: [5, 12, 18, 7, 0, 10, 22],
                backgroundColor: "#38bdf8"
            }]
        },
        options: {
            responsive: true,
            plugins: { legend: { labels: { color: "white" } } },
            scales: {
                x: { ticks: { color: "white" } },
                y: { ticks: { color: "white" } }
            }
        }
    });
}

/*==========================================
Overview Animation
==========================================*/
const cards = document.querySelectorAll(".overview-card,.forecast-card,.alert-card,.agri-card");
cards.forEach((card, index) => {
    card.style.opacity = "0";
    card.style.transform = "translateY(30px)";
    setTimeout(() => {
        card.style.transition = ".6s";
        card.style.opacity = "1";
        card.style.transform = "translateY(0)";
    }, index * 120);
});

console.log("INDRA Weather Dashboard Loaded Successfully");