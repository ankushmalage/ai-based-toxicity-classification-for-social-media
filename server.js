// ======================== IMPORTS ========================
const axios = require("axios");
const { spawn } = require("child_process");
const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const multer = require("multer");

// ======================== PYTHON PROCESS ========================
const pythonProcess = spawn("python", ["toxic_api.py"], { stdio: "inherit" });
pythonProcess.on("error", (err) => console.error("Failed to start Python process:", err));
process.on("exit", () => pythonProcess.kill());

// ======================== EXPRESS + MONGODB ========================
const port = 3020;
const app = express();
app.use(express.static(__dirname));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

mongoose.connect("mongodb://127.0.0.1:27017/UserData");
const db = mongoose.connection;
db.once("open", () => console.log("MongoDB connection Successful"));

// ======================== FILE UPLOAD SETUP (Multer) ========================
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage: storage });

// ======================== SCHEMAS ========================
const userSchema = new mongoose.Schema({ Username: String, email: String, password: String });
const Users = mongoose.model("UserData", userSchema);

const videoSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, required: true },
  keywords: [String],
  filename: String,
  path: String,
  originalname: String,
}, { timestamps: true });
const Video = mongoose.model("Video", videoSchema);

const classificationSchema = new mongoose.Schema({ direction: String, opinion: String, subtype: String }, {_id: false});
const modelScoresSchema = new mongoose.Schema({ Positive: Number, Negative: Number, Neutral: Number }, {_id: false});
const breakdownItemSchema = new mongoose.Schema({ clause: String, percentage: Number, classification: classificationSchema, model_scores: modelScoresSchema }, {_id: false});

const feedbackSchema = new mongoose.Schema({
    Username: String,
    email: String,
    feedback: String,
    sentiment: {
      original: String,
      overall_conclusion: { opinion: String, direction: String },
      breakdown: [breakdownItemSchema],
      suggested_reply: String 
    },
    admin_reply: { type: String, default: '' },
    videoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true },
    videoTitle: { type: String },
    status: { 
        type: String, 
        enum: ['approved', 'pending'], 
        default: 'approved' 
    }
  }, { timestamps: true });
const Feedback = mongoose.model("Feedback", feedbackSchema);

const settingsSchema = new mongoose.Schema({
    settingName: { type: String, unique: true, required: true },
    isEnabled: { type: Boolean, default: false }
});
const Setting = mongoose.model("Setting", settingsSchema);

const initializeSettings = async () => {
    try {
        const autoReplySetting = await Setting.findOne({ settingName: 'autoReply' });
        if (!autoReplySetting) {
            console.log("Initializing auto-reply setting in the database...");
            await new Setting({ settingName: 'autoReply', isEnabled: false }).save();
        }
    } catch (error) {
        console.error("Error initializing settings:", error);
    }
};
initializeSettings();

// ======================== ROUTES ========================
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));

// --- USER & AUTH ROUTES ---
app.post("/post", async (req, res) => {
  try {
    const { Username, email, password } = req.body;
    const exists = await Users.findOne({ email });
    if (exists) return res.json({ success: false, message: "User already exists!" });
    const USER = new Users({ Username, email, password });
    await USER.save();
    return res.json({
      success: true,
      message: "Account created successfully!",
      user: { Username: USER.Username, email: USER.email, role: "user" },
    });
  } catch (err) {
    console.error("Register error:", err);
    return res.json({ success: false, message: "Error creating account!" });
  }
});

app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (email === "ankita@admin.com" && password === "1234") {
      return res.json({
        success: true,
        message: "Admin login successful!",
        user: { Username: "Ankita", email: "ankita@admin.com", role: "admin" },
      });
    }
    const user = await Users.findOne({ email });
    if (!user || user.password !== password) {
      return res.json({ success: false, message: "Invalid username or password!" });
    }
    return res.json({
      success: true,
      message: "Login successful!",
      user: { Username: user.Username, email: user.email, role: "user" },
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.json({ success: false, message: "Something went wrong!" });
  }
});

app.post("/check-toxicity", async (req, res) => {
    try {
        const { text } = req.body;
        if (!text || text.trim().length < 15) {
            return res.json({ success: true, isToxic: false });
        }
        const response = await axios.post("http://127.0.0.1:5000/analyze", { text }, { timeout: 10000 });
        const analysis = response.data || {};
        const isToxic = analysis.overall_conclusion?.opinion === 'Toxic';
        return res.json({ success: true, isToxic: isToxic });
    } catch (apiErr) {
        console.error("Real-time toxicity check error:", apiErr.message);
        return res.json({ success: true, isToxic: false });
    }
});

app.post("/feedback", async (req, res) => {
  try {
    const { Username, email, feedback, videoId } = req.body;
    if (!videoId) { return res.status(400).json({ success: false, message: "Video ID is required." }); }
    let sentiment = {};
    try {
      const response = await axios.post("http://127.0.0.1:5000/analyze", { text: feedback }, { timeout: 30000 });
      sentiment = response.data || {};
      sentiment.suggested_reply = sentiment.suggested_reply || "No reply generated.";
    } catch (apiErr) {
      sentiment.suggested_reply = "Analysis failed.";
    }
    const video = await Video.findById(videoId);
    const newFeedback = new Feedback({
        Username, email, feedback, sentiment,
        videoId, videoTitle: video ? video.title : 'Unknown Video'
    });
    if (sentiment.overall_conclusion?.opinion === 'Toxic') {
        newFeedback.status = 'pending';
    } else {
        const autoReplySetting = await Setting.findOne({ settingName: 'autoReply' });
        if (autoReplySetting && autoReplySetting.isEnabled) {
            newFeedback.admin_reply = sentiment.suggested_reply;
        }
    }
    await newFeedback.save();
    return res.json({ 
      success: true, 
      message: "Feedback submitted!",
      feedback: newFeedback 
    });
  } catch (err) {
    return res.json({ success: false, message: "Error in saving feedback!" });
  }
});

// --- ADMIN ROUTES ---
app.post("/post-reply", async (req, res) => {
    try {
        const { feedbackId, replyText } = req.body;
        if (!feedbackId || replyText === undefined) {
            return res.status(400).json({ success: false, message: "ID and reply text are required." });
        }
        await Feedback.findByIdAndUpdate(feedbackId, { admin_reply: replyText });
        res.json({ success: true, message: "Reply posted successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Server error." });
    }
});

app.get("/get-autoreply-status", async (req, res) => {
    try {
        const setting = await Setting.findOne({ settingName: 'autoReply' });
        res.json({ success: true, isEnabled: setting ? setting.isEnabled : false });
    } catch (error) {
        res.status(500).json({ success: false });
    }
});

app.post("/toggle-autoreply", async (req, res) => {
    try {
        const setting = await Setting.findOne({ settingName: 'autoReply' });
        const newState = setting ? !setting.isEnabled : true;
        await Setting.updateOne({ settingName: 'autoReply' }, { isEnabled: newState }, { upsert: true });
        res.json({ success: true, isEnabled: newState });
    } catch (error) {
        res.status(500).json({ success: false });
    }
});

app.get("/pending-comments-count", async (req, res) => {
    try {
        const count = await Feedback.countDocuments({ status: 'pending' });
        res.json({ success: true, count });
    } catch (error) {
        res.status(500).json({ success: false });
    }
});

app.post("/approve-comment/:id", async (req, res) => {
    try {
        await Feedback.findByIdAndUpdate(req.params.id, { status: 'approved' });
        res.json({ success: true, message: "Comment approved." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Server error." });
    }
});

app.get("/get-comment-count/:videoId", async (req, res) => {
    try {
        const count = await Feedback.countDocuments({ videoId: req.params.videoId, status: 'approved' });
        res.json({ success: true, count });
    } catch (error) {
        res.status(500).json({ success: false, message: "Could not fetch comment count." });
    }
});


// ======================== VIDEO & DATA ROUTES ========================
app.post("/upload-video", upload.single('videoFile'), async (req, res) => {
  try {
    const { title, description, keywords } = req.body;
    if (!req.file || !title || !description) {
      return res.status(400).json({ success: false, message: "File, title, and description are required." });
    }
    const newVideo = new Video({
      title, description,
      keywords: keywords ? keywords.split(',').map(kw => kw.trim()) : [],
      filename: req.file.filename, path: req.file.path, originalname: req.file.originalname
    });
    await newVideo.save();
    res.json({ success: true, message: "Video uploaded successfully!", video: newVideo });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error during upload." });
  }
});

app.get("/get-all-videos", async (req, res) => {
  try {
    const videos = await Video.find().sort({ createdAt: -1 });
    res.json({ success: true, videos });
  } catch (err) {
    res.status(500).json({ success: false, message: "Error fetching videos." });
  }
});

app.get("/search-videos", async (req, res) => {
  try {
    const { query } = req.query;
    if (!query) {
      return res.status(400).json({ success: false, message: "Search query is required." });
    }
    const videos = await Video.find({
      $or: [
        { title: { $regex: query, $options: 'i' } },
        { description: { $regex: query, $options: 'i' } },
        { keywords: { $regex: query, $options: 'i' } }
      ]
    }).sort({ createdAt: -1 });
    res.json({ success: true, videos });
  } catch (err) {
    res.status(500).json({ success: false, message: "Error during search." });
  }
});

// --- NEW: ADMIN-ONLY ROUTE TO GET ALL FEEDBACKS ---
app.get("/admin/video-feedbacks/:id", async (req, res) => {
    try {
        const feedbacks = await Feedback.find({ videoId: req.params.id }).sort({ createdAt: -1 });
        res.json({ success: true, feedbacks });
    } catch (err) {
        console.error("Error fetching admin feedbacks:", err);
        res.status(500).json({ success: false, message: "Server error." });
    }
});

// *** THIS IS THE FIX ***
// PUBLIC-FACING ROUTE (remains filtered)
app.get("/video-details/:id", async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) {
      return res.status(404).json({ success: false, message: "Video not found." });
    }
    // This correctly filters to ONLY show approved comments to the public
    const feedbacks = await Feedback.find({ 
        videoId: req.params.id,
        status: 'approved'
    }).sort({ createdAt: -1 });

    res.json({ success: true, video, feedbacks });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error fetching video details." });
  }
});


// --- DELETE ROUTES ---
app.delete("/delete-feedback/:id", async (req, res) => {
  try {
    await Feedback.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

app.post("/delete-bulk", async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No IDs provided." });
    }
    await Feedback.deleteMany({ _id: { $in: ids } });
    res.json({ success: true, message: "Selected feedbacks deleted." });
  } catch (err) {
    res.status(500).json({ success: false, message: "Error deleting feedbacks." });
  }
});

// ======================== START SERVER ========================
app.listen(port, () => console.log("Server started on port", port));
