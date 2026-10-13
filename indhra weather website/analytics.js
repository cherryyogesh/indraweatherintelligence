// Mock alert stream mimicking real-time metadata 
const alertsData = [
    {
        severity: "critical",
        event: "Heavy Downpour & Flash Flood Warning",
        area: "Low-lying areas of Visakhapatnam",
        time: "11:30 AM",
        status: "Active"
    },
    {
        severity: "warning",
        event: "High Wind Gust Advisory (Up to 45 km/h)",
        area: "Coastal Beach Road Belt",
        time: "12:15 PM",
        status: "Active"
    },
    {
        severity: "warning",
        event: "Lightning Strike Activity Detected",
        area: "Gajuwaka & Inner Suburbs",
        time: "01:05 PM",
        status: "Active"
    },
    {
        severity: "advisory",
        event: "High Moisture & Humidity Discomfort",
        area: "City-wide",
        time: "02:00 PM",
        status: "Monitored"
    }
];

document.addEventListener("DOMContentLoaded", () => {
    const tbody = document.getElementById("alerts-tbody");
    const filterButtons = document.querySelectorAll(".filter-btn");

    // Dynamic rendering pattern
    function renderAlerts(filter = "all") {
        tbody.innerHTML = "";
        
        const filteredData = filter === "all" 
            ? alertsData 
            : alertsData.filter(item => item.severity === filter);

        if(filteredData.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: #7e8b9b;">No alerts found for this category.</td></tr>`;
            return;
        }

        filteredData.forEach(alert => {
            const row = document.createElement("tr");
            
            const statusClass = alert.status === "Active" ? "status-active" : "status-monitored";
            
            row.innerHTML = `
                <td><span class="badge ${alert.severity}">${alert.severity}</span></td>
                <td><strong>${alert.event}</strong></td>
                <td>${alert.area}</td>
                <td>${alert.time}</td>
                <td class="${statusClass}">${alert.status}</td>
            `;
            tbody.appendChild(row);
        });
    }

    // Assigning event handler filters
    filterButtons.forEach(btn => {
        btn.addEventListener("click", (e) => {
            filterButtons.forEach(b => b.classList.remove("active"));
            e.target.classList.add("active");
            
            const selectedFilter = e.target.getAttribute("data-filter");
            renderAlerts(selectedFilter);
        });
    });

    // Initial table population
    renderAlerts();
});