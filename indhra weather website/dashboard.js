document.addEventListener('DOMContentLoaded', () => {
    // Function to run and keep a highly precise top-header clock
    function updateLiveClock() {
        const timeContainer = document.querySelector('#live-clock .time');
        const dateContainer = document.querySelector('#live-clock .date');
        
        if (!timeContainer || !dateContainer) return;

        const now = new Date();

        // Options matching your app configuration locale
        const timeOptions = { hour: '2-digit', minute: '2-digit', hour12: true };
        const dateOptions = { weekday: 'long', month: 'short', day: '2-digit', year: 'numeric' };

        timeContainer.textContent = now.toLocaleTimeString('en-US', timeOptions);
        dateContainer.textContent = now.toLocaleDateString('en-US', dateOptions);
    }

    // Initialize immediate clock rendering and kickstart an interval routine
    updateLiveClock();
    setInterval(updateLiveClock, 60000); 
});