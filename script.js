// ===== Functions to switch between login and signup pages =====

function showLogin() {  
  document.getElementById("signupPage").classList.remove("active"); 
  document.getElementById("loginPage").classList.add("active");     
}

function showSignup() {  
  document.getElementById("loginPage").classList.remove("active");  
  document.getElementById("signupPage").classList.add("active");    
}

// ===== SIGNUP PROCESS =====
document.getElementById("registerForm").addEventListener("submit", async (e) => {  
  e.preventDefault(); 

  const formData = new FormData(e.target);
  const data = Object.fromEntries(formData);

  const res = await fetch("/post", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  const result = await res.json();
  const msg = document.getElementById("registerMessage");
  msg.textContent = result.message;
  msg.className = result.success ? "success" : "error";

  if (result.success) {
    localStorage.setItem("user", JSON.stringify(result.user));
    window.location.href = "/dashboard.html"; // UPDATED REDIRECT
  }
});


// ===== LOGIN PROCESS =====
document.getElementById("loginForm").addEventListener("submit", async (e) => {  
  e.preventDefault();

  const formData = new FormData(e.target);
  const data = Object.fromEntries(formData);

  const res = await fetch("/login", {             
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  const result = await res.json();
  const msg = document.getElementById("loginMessage");
  msg.textContent = result.message;
  msg.className = result.success ? "success" : "error";

  if (result.success) {                                 
    localStorage.setItem("user", JSON.stringify(result.user));

    if (result.user.role === "admin") {
      window.location.href = "/admin.html";
    } else {
      window.location.href = "/dashboard.html"; // UPDATED REDIRECT
    }

    e.target.reset();
  }
});