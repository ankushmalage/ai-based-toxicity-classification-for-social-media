document.addEventListener('DOMContentLoaded', () => {
    const userEmailDisplay = document.getElementById('user-email-display');
    const logoutBtn = document.getElementById('logout-btn');
    const videoContainer = document.getElementById('video-container');
    const searchForm = document.getElementById('search-form');
    const searchInput = document.getElementById('search-input');

    // --- Authentication ---
    const user = JSON.parse(localStorage.getItem("user"));
    if (!user) {
        window.location.href = '/index.html';
        return; // Stop the script if not logged in
    } else {
        // ✨ MODIFIED: Display the correct email based on user role
        // This ensures the admin email shows up for the admin, and user email for the user.
        userEmailDisplay.textContent = user.email;
        logoutBtn.style.display = 'block';
    }

    logoutBtn.addEventListener('click', () => {
        localStorage.removeItem('user');
        window.location.href = '/index.html';
    });

    // --- Main Function to Fetch and Display Videos ---
    async function fetchVideos(searchQuery = '') {
        videoContainer.innerHTML = '<div class="col-12 text-center"><div class="spinner-border text-primary" role="status"></div></div>';
        
        let url = '/get-all-videos';
        if (searchQuery) {
            url = `/search-videos?query=${encodeURIComponent(searchQuery)}`;
        }

        try {
            const response = await fetch(url);
            if (!response.ok) {
                 throw new Error(`HTTP error! Status: ${response.status}`);
            }
            const result = await response.json();

            if (result.success) {
                displayVideos(result.videos);
            } else {
                throw new Error(result.message || 'Failed to fetch videos');
            }
        } catch (error) {
            console.error('Error fetching videos:', error);
            videoContainer.innerHTML = '<p class="text-danger fw-bold">Could not load videos. Please check server connection and try again.</p>';
        }
    }

    // --- Function to Render Videos to the Page ---
    function displayVideos(videos) {
        if (!videos || videos.length === 0) {
            videoContainer.innerHTML = '<p class="text-muted">No videos found.</p>';
            return;
        }

        videoContainer.innerHTML = videos.map(video => {
            const title = video.title ?? 'Untitled Video';
            const description = (video.description ?? 'No description available.').substring(0, 100);

            return `
                <div class="col-12 col-md-6 col-lg-4">
                    <a href="/feedback.html?id=${video._id}" class="card h-100 video-card">
                        <div class="video-thumbnail d-flex align-items-center justify-content-center text-white-50">
                             (Video Preview)
                        </div>
                        <div class="card-body">
                            <h5 class="card-title">${title}</h5>
                            <p class="card-text text-muted">${description}...</p>
                        </div>
                        <div class="card-footer">
                            <small class="text-muted">Uploaded on ${new Date(video.createdAt).toLocaleDateString()}</small>
                        </div>
                    </a>
                </div>
            `;
        }).join('');
    }

    // --- Event Listener for the Search Form ---
    searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        fetchVideos(searchInput.value);
    });

    // --- Initial Call to Load All Videos when the Page Loads ---
    fetchVideos();
});