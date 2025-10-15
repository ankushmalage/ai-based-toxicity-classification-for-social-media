document.addEventListener('DOMContentLoaded', () => {
    // --- STATE AND CONFIG ---
    let allVideos = [];
    let feedbacksForSelectedVideo = [];
    let selectedVideoId = null;
    let analysisModal = null; 

    // --- UI ELEMENT SELECTORS ---
    const adminEmailDisplay = document.getElementById('admin-email-display');
    const logoutBtn = document.getElementById('logout-btn');
    const videoUploadForm = document.getElementById('videoUploadForm');
    const uploadBtn = document.getElementById('uploadBtn');
    const uploadStatus = document.getElementById('uploadStatus');
    const videoListContainer = document.getElementById('video-list-container');
    const feedbackContainer = document.getElementById('feedback-container');
    const selectedVideoTitle = document.getElementById('selected-video-title');
    const feedbackToolbar = document.getElementById('feedback-toolbar');
    const filterSelect = document.getElementById('filter-opinion');
    const selectAllCheckbox = document.getElementById('select-all-checkbox');
    const deleteSelectedBtn = document.getElementById('delete-selected-btn');
    const selectedCountSpan = document.getElementById('selected-count');
    const analysisBtn = document.getElementById('analysis-btn');
    const analysisResultsList = document.getElementById('analysis-results-list');
    const autoReplyToggle = document.getElementById('auto-reply-toggle');
    const pendingReviewAlert = document.getElementById('pending-review-alert');
    const pendingCountSpan = document.getElementById('pending-count');

    // --- INITIALIZATION ---
    function initializeDashboard() {
        analysisModal = new bootstrap.Modal(document.getElementById('analysisModal'));
        const adminUser = JSON.parse(localStorage.getItem("user"));
        if (adminUser && adminUser.role === 'admin') {
            adminEmailDisplay.textContent = adminUser.email;
            logoutBtn.style.display = 'block';
        } else {
            window.location.href = '/index.html';
            return;
        }
        
        fetchAndRenderVideos();
        addEventListeners();
        initializeAutoReplyToggle();
        checkForPendingComments();
        setInterval(checkForPendingComments, 15000);
    }

    // --- AUTO-REPLY AND PENDING COMMENT LOGIC ---
    async function initializeAutoReplyToggle() {
        try {
            const response = await fetch('/get-autoreply-status');
            const result = await response.json();
            if (result.success) {
                autoReplyToggle.checked = result.isEnabled;
            }
            autoReplyToggle.addEventListener('change', async () => {
                try {
                    await fetch('/toggle-autoreply', { method: 'POST' });
                } catch (error) {
                    alert('Error: Could not save the auto-reply setting.');
                }
            });
        } catch (error) {
            console.error('Failed to initialize auto-reply toggle:', error);
        }
    }

    async function checkForPendingComments() {
        try {
            const response = await fetch('/pending-comments-count');
            const result = await response.json();
            if (result.success && result.count > 0) {
                pendingCountSpan.textContent = result.count;
                pendingReviewAlert.classList.remove('d-none');
            } else {
                pendingReviewAlert.classList.add('d-none');
            }
        } catch (error) {
            console.error('Error checking for pending comments:', error);
        }
    }

    // --- DATA FETCHING & RENDERING ---
    async function fetchAndRenderVideos() {
        try {
            const response = await fetch('/get-all-videos');
            const result = await response.json();
            if (!result.success) throw new Error('Failed to fetch videos');
            allVideos = result.videos;
            videoListContainer.innerHTML = allVideos.length > 0
                ? allVideos.map(video => `
                    <li class="list-group-item list-group-item-action d-flex justify-content-between align-items-center video-list-item" data-video-id="${video._id}">
                        ${video.title}
                        <small class="text-muted">${new Date(video.createdAt).toLocaleDateString()}</small>
                    </li>
                `).join('')
                : '<li class="list-group-item">No videos uploaded yet.</li>';
        } catch (error) {
            videoListContainer.innerHTML = '<li class="list-group-item text-danger">Could not load videos.</li>';
        }
    }

    async function fetchFeedbacksForVideo(videoId) {
        selectedVideoId = videoId;
        const selectedVideo = allVideos.find(v => v._id === videoId);
        
        selectedVideoTitle.textContent = `Feedback for: ${selectedVideo.title}`;
        feedbackContainer.innerHTML = '<div class="spinner-border text-primary" role="status"><span class="visually-hidden">Loading...</span></div>';
        feedbackToolbar.classList.add('d-none');
        
        document.querySelectorAll('.video-list-item').forEach(item => {
            item.classList.toggle('active', item.dataset.videoId === videoId);
        });

        try {
            const response = await fetch(`/admin/video-feedbacks/${videoId}`);
            const result = await response.json();
            if (!result.success) throw new Error('Failed to fetch admin feedback');
            
            feedbacksForSelectedVideo = result.feedbacks;
            filterSelect.value = 'all';
            if (feedbacksForSelectedVideo.length > 0) {
                feedbackToolbar.classList.remove('d-none');
            }
            renderFeedbacks();
        } catch (error) {
            console.error('Error fetching admin feedback:', error);
            feedbackContainer.innerHTML = '<p class="text-danger">Could not load feedback for this video.</p>';
        }
    }
    
    function renderFeedbacks() {
        const filterValue = filterSelect.value;
        const filteredFeedbacks = filterValue === 'all'
            ? feedbacksForSelectedVideo
            : feedbacksForSelectedVideo.filter(fb => {
                const opinion = fb.sentiment?.overall_conclusion?.opinion;
                const status = fb.status;
                return opinion === filterValue || status === filterValue;
            });

        feedbackContainer.innerHTML = filteredFeedbacks.length === 0
            ? '<p class="text-muted">No feedback matches the current filter.</p>'
            : filteredFeedbacks.map(createFeedbackCardHTML).join('');
        updateBulkDeleteState();
    }

    // --- EVENT HANDLERS ---
    function addEventListeners() {
        videoUploadForm.addEventListener('submit', handleVideoUpload);
        filterSelect.addEventListener('change', renderFeedbacks);
        deleteSelectedBtn.addEventListener('click', deleteSelected);
        analysisBtn.addEventListener('click', calculateAndShowAnalysis);
        logoutBtn.addEventListener('click', () => {
            localStorage.removeItem('user');
            window.location.href = '/index.html';
        });
        videoListContainer.addEventListener('click', e => {
            const listItem = e.target.closest('.video-list-item');
            if (listItem) fetchFeedbacksForVideo(listItem.dataset.videoId);
        });
        selectAllCheckbox.addEventListener('change', () => {
            document.querySelectorAll('.feedback-checkbox').forEach(cb => cb.checked = selectAllCheckbox.checked);
            updateBulkDeleteState();
        });

        feedbackContainer.addEventListener('click', async (e) => {
            if (e.target.matches('.approve-btn')) {
                const button = e.target;
                const feedbackId = button.dataset.feedbackId;
                button.disabled = true;
                try {
                    await fetch(`/approve-comment/${feedbackId}`, { method: 'POST' });
                    fetchFeedbacksForVideo(selectedVideoId);
                    checkForPendingComments();
                } catch (error) {
                    alert('Failed to approve comment.');
                    button.disabled = false;
                }
            }
            
            if (e.target.classList.contains('post-reply-btn')) {
                const button = e.target;
                const { feedbackId, replyText } = button.dataset;
                button.disabled = true;
                button.textContent = 'Posting...';
                try {
                    const response = await fetch('/post-reply', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ feedbackId, replyText }),
                    });
                    if (!response.ok) throw new Error('Failed to post');
                    fetchFeedbacksForVideo(selectedVideoId);
                } catch (error) {
                    alert('Error: Could not post reply.');
                    button.disabled = false;
                    button.textContent = 'Post Auto-Reply';
                }
            }

            if (e.target.classList.contains('feedback-checkbox')) {
                updateBulkDeleteState();
            }
        });
    }

    async function handleVideoUpload(e) {
        e.preventDefault();
        const formData = new FormData(videoUploadForm);
        formData.append('title', document.getElementById('videoTitle').value);
        formData.append('description', document.getElementById('videoDescription').value);
        formData.append('keywords', document.getElementById('videoKeywords').value);
        formData.append('videoFile', document.getElementById('videoFileInput').files[0]);
        if (!formData.get('videoFile')) {
            uploadStatus.innerHTML = `<span class="text-danger">Please select a video file.</span>`;
            return;
        }
        uploadBtn.disabled = true;
        uploadBtn.textContent = 'Uploading...';
        uploadStatus.innerHTML = `Uploading...`;
        try {
            const response = await fetch('/upload-video', { method: 'POST', body: formData });
            const result = await response.json();
            if (result.success) {
                uploadStatus.innerHTML = `<span class="text-success">${result.message}</span>`;
                videoUploadForm.reset();
                fetchAndRenderVideos();
            } else {
                throw new Error(result.message || 'Upload failed');
            }
        } catch (error) {
            uploadStatus.innerHTML = `<span class="text-danger">Error: ${error.message}</span>`;
        } finally {
            uploadBtn.disabled = false;
            uploadBtn.textContent = 'Upload Video';
        }
    }

    // --- ANALYSIS AND DELETE LOGIC ---
    function updateBulkDeleteState() {
        const checkedBoxes = document.querySelectorAll('.feedback-checkbox:checked');
        selectedCountSpan.textContent = checkedBoxes.length;
        deleteSelectedBtn.disabled = checkedBoxes.length === 0;
        const totalVisible = document.querySelectorAll('.feedback-checkbox').length;
        selectAllCheckbox.checked = totalVisible > 0 && checkedBoxes.length === totalVisible;
        selectAllCheckbox.indeterminate = checkedBoxes.length > 0 && checkedBoxes.length < totalVisible;
    }

    function calculateAndShowAnalysis() {
        if (feedbacksForSelectedVideo.length === 0) {
            alert("No feedback data to analyze for this video.");
            return;
        }
        const counts = { Positive: 0, Negative: 0, Toxic: 0, Improvement: 0, Neutral: 0, Mixed: 0, pending: 0, approved: 0 };
        feedbacksForSelectedVideo.forEach(fb => {
            const opinion = fb.sentiment?.overall_conclusion?.opinion;
            if (opinion && counts.hasOwnProperty(opinion)) {
                counts[opinion]++;
            }
            const status = fb.status;
             if (status && counts.hasOwnProperty(status)) {
                counts[status]++;
            }
        });

        let maxCount = -1, maxOpinion = '';
        Object.keys(counts).forEach(opinion => {
            if (counts[opinion] > maxCount) {
                maxCount = counts[opinion];
                maxOpinion = opinion;
            }
        });

        analysisResultsList.innerHTML = `
            <li class="list-group-item d-flex justify-content-between align-items-center"><strong>Total Feedbacks</strong><span class="badge bg-dark rounded-pill">${feedbacksForSelectedVideo.length}</span></li>
            <li class="list-group-item d-flex justify-content-between align-items-center">Pending Review <span class="badge bg-warning text-dark rounded-pill">${counts.pending}</span></li>
            <hr>
            <li class="list-group-item d-flex justify-content-between align-items-center ${maxOpinion === 'Positive' ? 'active' : ''}">Positive <span class="badge bg-success rounded-pill">${counts.Positive}</span></li>
            <li class="list-group-item d-flex justify-content-between align-items-center ${maxOpinion === 'Negative' ? 'active' : ''}">Negative <span class="badge bg-warning text-dark rounded-pill">${counts.Negative}</span></li>
            <li class="list-group-item d-flex justify-content-between align-items-center ${maxOpinion === 'Improvement' ? 'active' : ''}">Improvement <span class="badge bg-info text-dark rounded-pill">${counts.Improvement}</span></li>
            <li class="list-group-item d-flex justify-content-between align-items-center ${maxOpinion === 'Toxic' ? 'active' : ''}">Toxic <span class="badge bg-danger rounded-pill">${counts.Toxic}</span></li>
            <li class="list-group-item d-flex justify-content-between align-items-center ${maxOpinion === 'Neutral' ? 'active' : ''}">Neutral <span class="badge bg-light text-dark rounded-pill">${counts.Neutral}</span></li>
            <li class="list-group-item d-flex justify-content-between align-items-center ${maxOpinion === 'Mixed' ? 'active' : ''}">Mixed <span class="badge bg-primary rounded-pill">${counts.Mixed}</span></li>`;
        analysisModal.show();
    }

    async function deleteSelected() {
        const idsToDelete = Array.from(document.querySelectorAll('.feedback-checkbox:checked')).map(cb => cb.value);
        if (idsToDelete.length === 0 || !confirm(`Permanently delete ${idsToDelete.length} feedback items?`)) return;
        try {
            await fetch('/delete-bulk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: idsToDelete }),
            });
            fetchFeedbacksForVideo(selectedVideoId);
            checkForPendingComments();
        } catch (error) {
            alert('An error occurred during bulk deletion.');
        }
    }
    
    window.deleteSingleFeedback = async (id) => {
        if (!confirm('Are you sure you want to permanently delete this feedback?')) return;
        try {
            await fetch(`/delete-feedback/${id}`, { method: 'DELETE' });
            fetchFeedbacksForVideo(selectedVideoId);
            checkForPendingComments();
        } catch (error) {
            alert('An error occurred while deleting.');
        }
    };

    // --- HTML GENERATION & HELPERS ---
    function createFeedbackCardHTML(feedback) {
        const conclusion = feedback.sentiment?.overall_conclusion || { opinion: 'N/A', direction: 'N/A' };
        const suggestedReply = feedback.sentiment?.suggested_reply || 'No suggestion available.';
        let replySectionHtml = '';
        if (feedback.status === 'approved') {
            if (feedback.admin_reply && feedback.admin_reply !== '') {
                replySectionHtml = `<div class="alert alert-success mt-3 py-2"><small class="fw-bold d-block text-success-emphasis">Reply Published:</small><p class="mb-0"><em>${feedback.admin_reply}</em></p></div>`;
            } else {
                replySectionHtml = `<div class="alert alert-light mt-3 py-2"><small class="fw-bold d-block text-muted">Suggested Reply:</small><p class="mb-0"><em>${suggestedReply}</em></p><button class="btn btn-sm btn-primary mt-2 post-reply-btn" data-feedback-id="${feedback._id}" data-reply-text="${suggestedReply.replace(/"/g, '&quot;')}">Post Auto-Reply</button></div>`;
            }
        }

        let managementButtons = '';
        if (feedback.status === 'pending') {
            managementButtons = `<button class="btn btn-sm btn-success approve-btn" data-feedback-id="${feedback._id}">Approve</button> <button class="btn btn-sm btn-danger" onclick="deleteSingleFeedback('${feedback._id}')">Delete</button>`;
        }

        return `
            <div class="col-12 col-lg-6">
                <div class="card h-100 ${feedback.status === 'pending' ? 'border-warning' : ''}">
                    <div class="card-header d-flex justify-content-between align-items-center">
                        <div class="form-check"><input class="form-check-input feedback-checkbox" type="checkbox" value="${feedback._id}" id="check-${feedback._id}"><label class="form-check-label fw-bold" for="check-${feedback._id}">${feedback.email}</label></div>
                        <small class="text-muted">${new Date(feedback.createdAt).toLocaleString()}</small>
                    </div>
                    <div class="card-body">
                        <p><strong>Status:</strong> ${getOpinionBadge(feedback.status, true)}</p>
                        <p class="card-text">"${feedback.feedback}"</p>
                        ${replySectionHtml}
                        <hr>
                        <h6 class="card-subtitle mb-2 text-muted">Overall Analysis</h6>
                        <p><strong>Opinion:</strong> ${getOpinionBadge(conclusion.opinion)}<br><strong>Direction:</strong> <span class="badge bg-secondary">${conclusion.direction}</span></p>
                    </div>
                    <div class="card-footer d-flex justify-content-between gap-2">
                        <div>${managementButtons}</div>
                        <div>
                            <button class="btn btn-sm btn-outline-primary" data-bs-toggle="collapse" data-bs-target="#details-${feedback._id}">Details</button>
                            ${feedback.status !== 'pending' ? `<button class="btn btn-sm btn-outline-danger" onclick="deleteSingleFeedback('${feedback._id}')">Delete</button>` : ''}
                        </div>
                    </div>
                    <div class="collapse" id="details-${feedback._id}"><div class="p-3 breakdown-details">${renderBreakdownDetails(feedback.sentiment.breakdown || [])}</div></div>
                </div>
            </div>`;
    }

    function getOpinionBadge(text, isStatus = false) {
        const textLower = text?.toLowerCase() || 'n/a';
        let map;
        if (isStatus) {
            map = { 'approved': 'bg-success', 'pending': 'bg-warning text-dark' };
        } else {
            map = { 'toxic': 'bg-danger', 'negative': 'bg-warning text-dark', 'improvement': 'bg-info text-dark', 'positive': 'bg-success', 'mixed': 'bg-primary', 'neutral': 'bg-light text-dark' };
        }
        return `<span class="badge ${map[textLower] || 'bg-secondary'}">${text}</span>`;
    }

    function renderBreakdownDetails(breakdown) {
        if (!breakdown || breakdown.length === 0) return '<p>No detailed breakdown available.</p>';
        return breakdown.map(item => `
            <div class="mb-3">
                <strong>Clause:</strong> <em>"${item.clause}"</em> (${item.percentage}%)
                <ul>
                    <li><strong>Opinion:</strong> ${item.classification.opinion} (${item.classification.subtype})</li>
                    <li><strong>Direction:</strong> ${item.classification.direction}</li>
                    <li><strong>Scores:</strong> <span class="text-success">Pos: ${item.model_scores.Positive}%</span>, <span class="text-danger">Neg: ${item.model_scores.Negative}%</span>, <span class="text-secondary">Neu: ${item.model_scores.Neutral}%</span></li>
                </ul>
            </div>`).join('<hr class="my-2">');
    }

    // --- START THE DASHBOARD ---
    initializeDashboard();
});
