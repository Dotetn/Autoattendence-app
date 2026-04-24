const STUDENTS_KEY = "faceAttendanceStudents";
const ATTENDANCE_KEY = "faceAttendanceRecords";
const PRELOADED_STUDENTS = [
  { name: "PRADEEP K R", registerNumber: "06071991" },
];

const showAttendanceBtn = document.getElementById("showAttendanceBtn");
const showSignupBtn = document.getElementById("showSignupBtn");
const exportBtn = document.getElementById("exportBtn");
const pdfBtn = document.getElementById("pdfBtn");
const attendancePanel = document.getElementById("attendancePanel");
const signupPanel = document.getElementById("signupPanel");
const signupForm = document.getElementById("signupForm");
const signupMessage = document.getElementById("signupMessage");
const attendanceForm = document.getElementById("attendanceForm");
const attendanceMessage = document.getElementById("attendanceMessage");
const attendanceRegisterNumber = document.getElementById("attendanceRegisterNumber");
const attendanceStudentName = document.getElementById("attendanceStudentName");
const attendanceStudentNumber = document.getElementById("attendanceStudentNumber");
const latitudeText = document.getElementById("latitudeText");
const longitudeText = document.getElementById("longitudeText");
const placeNameText = document.getElementById("placeNameText");
const captureStatus = document.getElementById("captureStatus");
const faceDetectionText = document.getElementById("faceDetectionText");
const studentList = document.getElementById("studentList");
const getLocationBtn = document.getElementById("getLocationBtn");
const openCameraBtn = document.getElementById("openCameraBtn");
const closeCameraBtn = document.getElementById("closeCameraBtn");
const captureBtn = document.getElementById("captureBtn");
const cameraPreview = document.getElementById("cameraPreview");
const captureCanvas = document.getElementById("captureCanvas");
const facePreview = document.getElementById("facePreview");
const confirmationCard = document.getElementById("confirmationCard");
const confirmationName = document.getElementById("confirmationName");
const confirmationMeta = document.getElementById("confirmationMeta");
const confirmationFace = document.getElementById("confirmationFace");
const attendanceHistoryBody = document.getElementById("attendanceHistoryBody");

let currentStream = null;
let currentLocation = null;
let capturedFaceImage = "";
let faceDetector = null;
let detectionTimer = null;
let latestFaceDetected = false;

function readJson(key) {
  const rawValue = localStorage.getItem(key);
  return rawValue ? JSON.parse(rawValue) : [];
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getStudents() {
  return readJson(STUDENTS_KEY);
}

function saveStudents(students) {
  writeJson(STUDENTS_KEY, students);
}

function getAttendanceRecords() {
  return readJson(ATTENDANCE_KEY);
}

function saveAttendanceRecords(records) {
  writeJson(ATTENDANCE_KEY, records);
}

function setActivePanel(panel) {
  const showAttendance = panel === "attendance";
  attendancePanel.classList.toggle("hidden", !showAttendance);
  signupPanel.classList.toggle("hidden", showAttendance);
  showAttendanceBtn.classList.toggle("active", showAttendance);
  showSignupBtn.classList.toggle("active", !showAttendance);
}

function initializeStudents() {
  const savedStudents = getStudents();
  if (savedStudents.length) {
    return;
  }

  saveStudents(PRELOADED_STUDENTS);
}

function renderStudents() {
  const students = getStudents();

  if (!students.length) {
    studentList.innerHTML = "<p class='empty-note'>No students signed up yet.</p>";
    return;
  }

  studentList.innerHTML = students
    .map((student) => `
      <article class="student-item">
        <strong>${student.name}</strong>
        <span>${student.registerNumber}</span>
      </article>
    `)
    .join("");
}

function renderAttendanceHistory() {
  const records = getAttendanceRecords().slice().reverse();

  if (!records.length) {
    attendanceHistoryBody.innerHTML = `
      <tr>
        <td colspan="5">No attendance submitted yet.</td>
      </tr>
    `;
    return;
  }

  attendanceHistoryBody.innerHTML = records
    .map((record) => `
      <tr>
        <td>${escapeHtml(record.name)}</td>
        <td>${escapeHtml(record.registerNumber)}</td>
        <td>${escapeHtml(record.date)}</td>
        <td>${escapeHtml(record.time)}</td>
        <td>${escapeHtml(record.placeName || "")}</td>
      </tr>
    `)
    .join("");
}

function resetAttendanceState() {
  currentLocation = null;
  capturedFaceImage = "";
  latestFaceDetected = false;
  latitudeText.textContent = "-";
  longitudeText.textContent = "-";
  placeNameText.textContent = "-";
  captureStatus.textContent = "Not captured";
  faceDetectionText.textContent = "Not started";
  facePreview.removeAttribute("src");
}

function findStudent(registerNumber) {
  const students = getStudents();
  return students.find(
    (student) => student.registerNumber === registerNumber.trim().toUpperCase()
  );
}

async function getLocation() {
  if (!navigator.geolocation) {
    throw new Error("Location is not supported in this browser.");
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
          placeName: "",
        });
      },
      () => reject(new Error("Location permission denied or unavailable.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

async function getPlaceName(latitude, longitude) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error("Could not fetch place name.");
  }

  const data = await response.json();
  return data.display_name || "Place name not available";
}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera is not supported in this browser.");
  }

  closeCamera();
  try {
    currentStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (error) {
    throw new Error(`Camera access failed: ${error.message}`);
  }

  cameraPreview.srcObject = currentStream;

  await new Promise((resolve, reject) => {
    cameraPreview.onloadedmetadata = async () => {
      try {
        await cameraPreview.play();
        resolve();
      } catch (error) {
        reject(error);
      }
    };
  });

  captureStatus.textContent = "Camera opened";
  await startFaceDetection();
}

function closeCamera() {
  stopFaceDetection();
  if (!currentStream) {
    return;
  }

  currentStream.getTracks().forEach((track) => track.stop());
  currentStream = null;
  cameraPreview.srcObject = null;
}

async function ensureFaceDetector() {
  if (faceDetector) {
    return faceDetector;
  }

  if (typeof FaceDetection === "undefined") {
    throw new Error("AI face detection library could not be loaded.");
  }

  faceDetector = new FaceDetection({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_detection/${file}`,
  });

  faceDetector.setOptions({
    model: "short",
    minDetectionConfidence: 0.5,
  });

  faceDetector.onResults((results) => {
    latestFaceDetected = Boolean(results.detections && results.detections.length);
    faceDetectionText.textContent = latestFaceDetected ? "Face detected" : "No face detected";
  });

  return faceDetector;
}

async function detectFaceOnce() {
  if (!currentStream) {
    return;
  }

  const detector = await ensureFaceDetector();
  await detector.send({ image: cameraPreview });
}

async function startFaceDetection() {
  await ensureFaceDetector();
  stopFaceDetection();
  faceDetectionText.textContent = "Detecting...";

  detectionTimer = window.setInterval(async () => {
    try {
      await detectFaceOnce();
    } catch (error) {
      faceDetectionText.textContent = "Detection error";
      window.clearInterval(detectionTimer);
      detectionTimer = null;
    }
  }, 700);
}

function stopFaceDetection() {
  if (detectionTimer) {
    window.clearInterval(detectionTimer);
    detectionTimer = null;
  }
}

function captureFace() {
  if (!currentStream) {
    throw new Error("Open the camera first.");
  }

  if (!latestFaceDetected) {
    throw new Error("AI face detection did not find a face. Keep your face visible and try again.");
  }

  const width = cameraPreview.videoWidth;
  const height = cameraPreview.videoHeight;

  if (!width || !height) {
    throw new Error("Camera preview is not ready yet.");
  }

  captureCanvas.width = width;
  captureCanvas.height = height;
  const context = captureCanvas.getContext("2d");
  context.drawImage(cameraPreview, 0, 0, width, height);
  capturedFaceImage = captureCanvas.toDataURL("image/png");
  facePreview.src = capturedFaceImage;
  captureStatus.textContent = "Face captured";
}

function downloadCsv(filename, rows) {
  const csvContent = rows
    .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
    .join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getLast30DaysRecords() {
  const records = getAttendanceRecords();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);

  return records.filter((record) => {
    const recordDate = new Date(`${record.date}T00:00:00`);
    return recordDate >= cutoff;
  });
}

function export30DayPdf() {
  const records = getLast30DaysRecords();

  if (!records.length) {
    attendanceMessage.textContent = "No attendance records found in the last 30 days.";
    return;
  }

  const rows = records
    .map((record, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(record.name)}</td>
        <td>${escapeHtml(record.registerNumber)}</td>
        <td>${escapeHtml(record.date)}</td>
        <td>${escapeHtml(record.time)}</td>
        <td>${escapeHtml(record.latitude)}</td>
        <td>${escapeHtml(record.longitude)}</td>
        <td>${escapeHtml(record.placeName || "")}</td>
      </tr>
    `)
    .join("");

  const reportWindow = window.open("", "_blank", "width=1100,height=800");
  if (!reportWindow) {
    attendanceMessage.textContent = "Please allow popups to generate the PDF report.";
    return;
  }

  reportWindow.document.write(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>30-Day Attendance Report</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 32px; color: #1a2740; }
        h1, h2, p { margin: 0 0 12px; }
        table { width: 100%; border-collapse: collapse; margin-top: 20px; }
        th, td { border: 1px solid #bcc6d8; padding: 10px; text-align: left; font-size: 14px; }
        th { background: #eaf1f8; }
      </style>
    </head>
    <body>
      <h1>Sri Krishna Polytechnic College</h1>
      <h2>Department of Automobile Engineering</h2>
      <p>30-Day Student Attendance Report</p>
      <p>Generated on: ${new Date().toLocaleString()}</p>
      <table>
        <thead>
          <tr>
            <th>S.No</th>
            <th>Name</th>
            <th>Register Number</th>
            <th>Date</th>
            <th>Time</th>
            <th>Latitude</th>
            <th>Longitude</th>
            <th>Place Name</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </body>
    </html>
  `);
  reportWindow.document.close();
  reportWindow.focus();
  reportWindow.print();
}

showAttendanceBtn.addEventListener("click", () => {
  setActivePanel("attendance");
});

showSignupBtn.addEventListener("click", () => {
  setActivePanel("signup");
});

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = document.getElementById("signupName").value.trim();
  const registerNumber = document.getElementById("signupRegisterNumber").value.trim().toUpperCase();

  if (!name || !registerNumber) {
    signupMessage.textContent = "Enter both name and register number.";
    return;
  }

  const students = getStudents();
  const alreadyExists = students.some((student) => student.registerNumber === registerNumber);

  if (alreadyExists) {
    signupMessage.textContent = "This register number already exists.";
    return;
  }

  students.push({ name, registerNumber });
  saveStudents(students);
  signupForm.reset();
  signupMessage.textContent = "Student signed up successfully.";
  renderStudents();
});

attendanceRegisterNumber.addEventListener("input", () => {
  const student = findStudent(attendanceRegisterNumber.value);
  attendanceStudentName.textContent = student ? student.name : "-";
  attendanceStudentNumber.textContent = student ? student.registerNumber : "-";
  confirmationCard.classList.add("hidden");
});

getLocationBtn.addEventListener("click", async () => {
  try {
    attendanceMessage.textContent = "Getting location...";
    currentLocation = await getLocation();
    attendanceMessage.textContent = "Getting place name...";
    currentLocation.placeName = await getPlaceName(currentLocation.latitude, currentLocation.longitude);
    latitudeText.textContent = currentLocation.latitude;
    longitudeText.textContent = currentLocation.longitude;
    placeNameText.textContent = currentLocation.placeName;
    attendanceMessage.textContent = "Location and place name captured.";
  } catch (error) {
    attendanceMessage.textContent = error.message;
  }
});

openCameraBtn.addEventListener("click", async () => {
  try {
    attendanceMessage.textContent = "Opening camera...";
    await openCamera();
    attendanceMessage.textContent = "Camera opened. Now click Capture Face.";
  } catch (error) {
    attendanceMessage.textContent = error.message;
  }
});

closeCameraBtn.addEventListener("click", () => {
  closeCamera();
  attendanceMessage.textContent = "Camera closed.";
});

captureBtn.addEventListener("click", () => {
  try {
    captureFace();
    attendanceMessage.textContent = "Face captured successfully.";
  } catch (error) {
    attendanceMessage.textContent = error.message;
  }
});

attendanceForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const registerNumber = attendanceRegisterNumber.value.trim().toUpperCase();
  const student = findStudent(registerNumber);

  if (!student) {
    attendanceMessage.textContent = "Register number not found. Please sign up first.";
    return;
  }

  if (!currentLocation) {
    attendanceMessage.textContent = "Please capture location first.";
    return;
  }

  if (!capturedFaceImage) {
    attendanceMessage.textContent = "Please capture face before submitting.";
    return;
  }

  if (!latestFaceDetected) {
    attendanceMessage.textContent = "Face not detected by AI. Keep your face visible and capture again.";
    return;
  }

  const now = new Date();
  const record = {
    name: student.name,
    registerNumber: student.registerNumber,
    latitude: currentLocation.latitude,
    longitude: currentLocation.longitude,
    placeName: currentLocation.placeName,
    date: now.toISOString().slice(0, 10),
    time: now.toLocaleTimeString(),
  };

  try {
    const records = getAttendanceRecords();
    records.push(record);
    saveAttendanceRecords(records);
    renderAttendanceHistory();
  } catch (error) {
    attendanceMessage.textContent = "Attendance could not be saved in browser storage.";
    return;
  }

  attendanceMessage.textContent = "Attendance submitted successfully.";
  confirmationName.textContent = student.name;
  confirmationMeta.textContent = `Register Number: ${student.registerNumber} | ${record.placeName} | Date: ${record.date} | Time: ${record.time} | Attendance updated`;
  confirmationFace.src = capturedFaceImage;
  confirmationCard.classList.remove("hidden");
  closeCamera();
  attendanceForm.reset();
  attendanceStudentName.textContent = "-";
  attendanceStudentNumber.textContent = "-";
  resetAttendanceState();
});

exportBtn.addEventListener("click", () => {
  const records = getAttendanceRecords();

  if (!records.length) {
    attendanceMessage.textContent = "No attendance records available to export.";
    return;
  }

  const rows = [
    ["Name", "Register Number", "Date", "Time", "Latitude", "Longitude", "Place Name"],
    ...records.map((record) => [
      record.name,
      record.registerNumber,
      record.date,
      record.time,
      record.latitude,
      record.longitude,
      record.placeName || "",
    ]),
  ];

  const filename = `attendance_records_${new Date().toISOString().slice(0, 10)}.csv`;
  downloadCsv(filename, rows);
  attendanceMessage.textContent = `Attendance CSV downloaded as ${filename}. Check your browser downloads.`;
});

pdfBtn.addEventListener("click", () => {
  export30DayPdf();
});

window.addEventListener("beforeunload", () => {
  closeCamera();
});

initializeStudents();
resetAttendanceState();
renderStudents();
renderAttendanceHistory();
