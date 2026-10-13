document.addEventListener('DOMContentLoaded', () => {
    // Keep header synchronization dynamic and live
    function updateForecastClock() {
        const timeContainer = document.querySelector('#live-clock .time');
        const dateContainer = document.querySelector('#live-clock .date');
        
        if (!timeContainer || !dateContainer) return;

        const now = new Date();
        const timeOptions = { hour: '2-digit', minute: '2-digit', hour12: true };
        const dateOptions = { weekday: 'long', month: 'short', day: '2-digit', year: 'numeric' };

        timeContainer.textContent = now.toLocaleTimeString('en-US', timeOptions);
        dateContainer.textContent = now.toLocaleDateString('en-US', dateOptions);
    }

    updateForecastClock();
    setInterval(updateForecastClock, 60000);

    // Interactive Element: Allow user to change selected active focus hour element
    const hourlyCards = document.querySelectorAll('.hourly-card');
    hourlyCards.forEach(card => {
        card.addEventListener('click', () => {
            hourlyCards.forEach(c => c.classList.remove('active'));
            card.classList.add('active');
        });
    });
});