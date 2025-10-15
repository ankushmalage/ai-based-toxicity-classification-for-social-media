document.addEventListener('DOMContentLoaded', () => {
    // --- Auth and UI Elements ---
    const user = JSON.parse(localStorage.getItem("user"));
    if (!user) {
        window.location.href = '/index.html';
        return; // Stop script execution if not logged in
    }
    
    document.getElementById('user-email-display').textContent = user.email;
    const logoutBtn = document.getElementById('logout-btn');
    logoutBtn.style.display = 'block';
    logoutBtn.addEventListener('click', () => {
        localStorage.removeItem('user');
        window.location.href = '/index.html';
    });
    
    // --- Page Elements ---
    const videoPlayer = document.getElementById('video-player');
    const videoTitle = document.getElementById('video-title');
    const videoDescription = document.getElementById('video-description');
    const feedbackList = document.getElementById('feedback-list');
    const feedbackForm = document.getElementById('feedbackForm');
    const feedbackText = document.getElementById('feedbackText');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const toxicityWarning = document.getElementById('toxicity-warning');
    
    const toxicKeywords = ['kill', 'hate', 'dumb', 'stupid', 'idiot', 'die'];

    // --- Get Video ID from URL ---
    const urlParams = new URLSearchParams(window.location.search);
    const videoId = urlParams.get('id');
    if (!videoId) {
        document.querySelector('main').innerHTML = '<div class="alert alert-danger">Error: Video ID is missing from the URL.</div>';
        return;
    }

    let currentCommentCount = 0;
    let pollingInterval = null;
    let debounceTimer = null;

    // --- Fetch Video and Feedback Data ---
    async function loadVideoAndFeedbacks() {
        try {
            const response = await fetch(`/video-details/${videoId}`);
            const result = await response.json();

            if (!result.success) throw new Error(result.message);

            const { video, feedbacks } = result;

            videoPlayer.src = `/${video.path}`;
            videoTitle.textContent = video.title;
            videoDescription.textContent = video.description;

            currentCommentCount = feedbacks.length;
            displayFeedbacks(feedbacks);

        } catch (error) {
            console.error('Error loading page:', error);
            document.querySelector('main').innerHTML = `<div class="alert alert-danger">Error: ${error.message}</div>`;
            if (pollingInterval) clearInterval(pollingInterval);
        }
    }
    
    async function checkForNewComments() {
        try {
            const response = await fetch(`/get-comment-count/${videoId}`);
            const result = await response.json();
            if (result.success && result.count > currentCommentCount) {
                await loadVideoAndFeedbacks();
            }
        } catch (error) {
            console.error("Polling error:", error);
        }
    }

    const handleToxicityCheck = async () => {
        const text = feedbackText.value;
        if (text.trim().length < 15) {
            toxicityWarning.style.display = 'none';
            return;
        }
        try {
            const response = await fetch('/check-toxicity', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text })
            });
            const result = await response.json();
            if (result.success) {
                toxicityWarning.style.display = result.isToxic ? 'inline' : 'none';
            }
        } catch (error) {
            toxicityWarning.style.display = 'none';
        }
    };

    feedbackText.addEventListener('input', () => {
        const currentText = feedbackText.value.toLowerCase();
        const hasToxicKeyword = toxicKeywords.some(keyword => currentText.includes(keyword));
        if (hasToxicKeyword) {
            toxicityWarning.style.display = 'inline';
            clearTimeout(debounceTimer);
        } else {
            toxicityWarning.style.display = 'none';
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(handleToxicityCheck, 500);
        }
    });

    function createFeedbackHtml(fb) {
        const adminReplyHtml = (fb.admin_reply && fb.admin_reply.trim() !== '') 
            ? `
            <div class="alert alert-secondary p-2 mt-2">
                <strong class="d-block" style="font-size: 0.9em;">Admin Reply:</strong>
                <p class="mb-0" style="font-size: 0.9em;">${fb.admin_reply}</p>
            </div>`
            : '';

        return `
            <div class="list-group-item">
                <div class="d-flex w-100 justify-content-between">
                    <h6 class="mb-1">${fb.email}</h6>
                    
                    <small>${new Date(fb.createdAt).toLocaleString()}</small>
                </div>
                <p class="mb-1">${fb.feedback}</p>
                ${adminReplyHtml}
            </div>
        `;
    }

    function displayFeedbacks(feedbacks) {
        if (feedbacks.length === 0) {
            feedbackList.innerHTML = '<p class="text-muted">Be the first to comment!</p>';
            return;
        }
        feedbackList.innerHTML = feedbacks.map(createFeedbackHtml).join('');
    }

    feedbackForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const feedbackContent = feedbackText.value.trim();
        if (!feedbackContent) return;

        try {
            const response = await fetch('/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    Username: user.Username,
                    email: user.email,
                    feedback: feedbackContent,
                    videoId: videoId
                })
            });
            const result = await response.json();
            feedbackMessage.className = result.success ? 'text-success' : 'text-danger';
            feedbackMessage.textContent = result.message;

            if (result.success) {
                feedbackForm.reset();
                toxicityWarning.style.display = 'none';
                
                const newFeedbackData = result.feedback;

                if (newFeedbackData.status === 'pending') {
                    const pendingHtml = `
                        <div class="list-group-item list-group-item-warning">
                            <h6 class="mb-1">${newFeedbackData.email}</h6>
                            <p class="mb-1 fst-italic">"${newFeedbackData.feedback}"</p>
                            <hr class="my-2">
                            <small class="text-muted">
                                Your comment is on hold for review. This is to ensure it meets our community guidelines before being published.
                            </small>
                        </div>
                    `;
                    const tempDiv = document.createElement('div');
                    tempDiv.innerHTML = pendingHtml;
                    const pendingElement = tempDiv.firstElementChild;
                    
                    const placeholder = feedbackList.querySelector('p.text-muted');
                    if (placeholder) placeholder.remove();
                    feedbackList.prepend(pendingElement);
                } else {
                    const newCommentHtml = createFeedbackHtml(newFeedbackData);
                    const tempDiv = document.createElement('div');
                    tempDiv.innerHTML = newCommentHtml;
                    const newCommentElement = tempDiv.firstElementChild;

                    const placeholder = feedbackList.querySelector('p.text-muted');
                    if (placeholder) placeholder.remove();

                    feedbackList.prepend(newCommentElement);
                    currentCommentCount++; 
                }
                
                setTimeout(() => {
                    feedbackMessage.textContent = '';
                }, 3000);
            }
        } catch (error) {
            console.error('Submission error:', error);
            feedbackMessage.className = 'text-danger';
            feedbackMessage.textContent = 'An error occurred while submitting feedback.';
        }
    });

    // --- Initial Load & Start Polling ---
    loadVideoAndFeedbacks();
    pollingInterval = setInterval(checkForNewComments, 5000);
});

