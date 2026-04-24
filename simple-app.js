const STUDENTS_KEY = "simpleFaceStudents";
const ATTENDANCE_KEY = "simpleFaceAttendance";
const FACE_MODEL_URL = "https://justadudewhohacks.github.io/face-api.js/models";
const FACE_MATCH_THRESHOLD = 0.52;

const showAttendanceBtn = document.getElementById("showAttendanceBtn");
const showSignupBtn = document.getElementById("showSignupBtn");
const exportBtn = document.getElementById("exportBtn");
const pdfBtn = document.getElementById("pdfBtn");
const attendancePanel = document.getElementById("attendancePanel");
const signupPanel = document.getElementById("signupPanel");

const attendanceForm = document.getElementById("attendanceForm");
const attendanceMessage = document.getElementById("attendanceMessage");
const attendanceRegisterNumber = document.getElementById("attendanceRegisterNumber");
const attendanceStudentName = document.getElementById("attendanceStudentName");
const attendanceStudentNumber = document.getElementById("attendanceStudentNumber");
const latitudeText = document.getElementById("latitudeText");
const longitudeText = document.getElementById("longitudeText");
const placeNameText = document.getElementById("placeNameText");
const faceMatchText = document.getElementById("faceMatchText");
const getLocationBtn = document.getElementById("getLocationBtn");
const openCameraBtn = document.getElementById("openCameraBtn");
const captureBtn = document.getElementById("captureBtn");
const closeCameraBtn = document.getElementById("closeCameraBtn");
const cameraPreview = document.getElementById("cameraPreview");
const captureCanvas = document.getElementById("captureCanvas");
const facePreview = document.getElementById("facePreview");
const confirmationCard = document.getElementById("confirmationCard");
const confirmationName = document.getElementById("confirmationName");
const confirmationMeta = document.getElementById("confirmationMeta");
const confirmationFace = document.getElementById("confirmationFace");
const attendanceHistoryBody = document.getElementById("attendanceHistoryBody");

const signupForm = document.getElementById("signupForm");
const signupMessage = document.getElementById("signupMessage");
const signupOpenCameraBtn = document.getElementById("signupOpenCameraBtn");
const signupCaptureBtn = document.getElementById("signupCaptureBtn");
const signupCloseCameraBtn = document.getElementById("signupCloseCameraBtn");
const signupCameraPreview = document.getElementById("signupCameraPreview");
const signupCaptureCanvas = document.getElementById("signupCaptureCanvas");
const signupFacePreview = document.getElementById("signupFacePreview");
const signupFaceStatus = document.getElementById("signupFaceStatus");
const studentList = document.getElementById("studentList");

let attendanceStream = null;
let signupStream = null;
let faceModelsPromise = null;
let currentLocation = null;
let signupDescriptor = null;
let signupImage = "";
let signinDescriptor = null;
let signinImage = "";

function readJson(key) {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : [];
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

function getAttendance() {
  return readJson(ATTENDANCE_KEY);
}

function saveAttendance(records) {
  writeJson(ATTENDANCE_KEY, records);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setPanel(panel) {
  const isSignIn = panel === "signin";
  attendancePanel.classList.toggle("hidden", !isSignIn);
  signupPanel.classList.toggle("hidden", isSignIn);
  showAttendanceBtn.classList.toggle("active", isSignIn);
  showSignupBtn.classList.toggle("active", !isSignIn);
}

function findStudent(registerNumber) {
  return getStudents().find(
    (student) => student.registerNumber === registerNumber.trim().toUpperCase()
  );
}

function resetSigninState() {
  currentLocation = null;
  signinDescriptor = null;
  signinImage = "";
  latitudeText.textContent = "-";
  longitudeText.textContent = "-";
  placeNameText.textContent = "-";
  faceMatchText.textContent = "Not checked";
  facePreview.removeAttribute("src");
}

function resetSignupState() {
  signupDescriptor = null;
  signupImage = "";
  signupFaceStatus.textContent = "Not captured";
  signupFacePreview.removeAttribute("src");
}

function renderStudents() {
  const students = getStudents();
  if (!students.length) {
    studentList.innerHTML = "<p class='empty-note'>No students registered yet.</p>";
    return;
  }

  studentList.innerHTML = students.map((student) => `
    <article class="student-item">
      <strong>${escapeHtml(student.name)}</strong>
      <span>${escapeHtml(student.registerNumber)}</span>
      <span>${escapeHtml(student.dateOfBirth)}</span>
    </article>
  `).join("");
}

function renderAttendanceHistory() {
  const rows = getAttendance().slice().reverse();
  if (!rows.length) {
    attendanceHistoryBody.innerHTML = "<tr><td colspan='5'>No attendance submitted yet.</td></tr>";
    return;
  }

  attendanceHistoryBody.innerHTML = rows.map((record) => `
    <tr>
      <td>${escapeHtml(record.name)}</td>
      <td>${escapeHtml(record.registerNumber)}</td>
      <td>${escapeHtml(record.date)}</td>
      <td>${escapeHtml(record.time)}</td>
      <td>${escapeHtml(record.placeName)}</td>
    </tr>
  `).join("");
}

async function ensureFaceModels() {
  if (faceModelsPromise) {
    return faceModelsPromise;
  }

  if (typeof faceapi === "undefined") {
    throw new Error("Face recognition library not loaded.");
  }

  faceModelsPromise = Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL_URL),
    faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_URL),
  ]);
  return faceModelsPromise;
}

async function getFaceDescriptor(input) {
  await ensureFaceModels();
  const result = await faceapi
    .detectSingleFace(input, new faceapi.TinyFaceDetectorOptions())
    .withFaceLandmarks()
    .withFaceDescriptor();
  return result ? Array.from(result.descriptor) : null;
}

function distanceBetween(a, b) {
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) {
    const diff = a[index] - b[index];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

async function openStream(videoElement, type) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: "user",
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  });

  videoElement.srcObject = stream;
  await new Promise((resolve, reject) => {
    videoElement.onloadedmetadata = async () => {
      try {
        await videoElement.play();
        resolve();
      } catch (error) {
        reject(error);
      }
    };
  });

  if (type === "signin") {
    attendanceStream = stream;
  } else {
    signupStream = stream;
  }
}

function closeStream(type) {
  const stream = type === "signin" ? attendanceStream : signupStream;
  const videoElement = type === "signin" ? cameraPreview : signupCameraPreview;
  if (!stream) {
    return;
  }

  stream.getTracks().forEach((track) => track.stop());
  videoElement.srcObject = null;

  if (type === "signin") {
    attendanceStream = null;
  } else {
    signupStream = null;
  }
}

function captureImage(videoElement, canvasElement) {
  const width = videoElement.videoWidth;
  const height = videoElement.videoHeight;
  if (!width || !height) {
    throw new Error("Camera preview is not ready yet.");
  }

  canvasElement.width = width;
  canvasElement.height = height;
  const context = canvasElement.getContext("2d");
  context.drawImage(videoElement, 0, 0, width, height);
  return canvasElement.toDataURL("image/png");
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
        });
      },
      () => reject(new Error("Location permission denied or unavailable.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

async function getPlaceName(latitude, longitude) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error("Could not fetch place name.");
  }
  const data = await response.json();
  return data.display_name || "Place name not available";
}

function downloadCsv(filename, rows) {
  const csvText = rows
    .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

showAttendanceBtn.addEventListener("click", () => {
  setPanel("signin");
});

showSignupBtn.addEventListener("click", () => {
  setPanel("signup");
});

attendanceRegisterNumber.addEventListener("input", () => {
  const student = findStudent(attendanceRegisterNumber.value);
  attendanceStudentName.textContent = student ? student.name : "-";
  attendanceStudentNumber.textContent = student ? student.registerNumber : "-";
  faceMatchText.textContent = "Not checked";
  signinDescriptor = null;
  signinImage = "";
  facePreview.removeAttribute("src");
  confirmationCard.classList.add("hidden");
});

signupOpenCameraBtn.addEventListener("click", async () => {
  try {
    signupMessage.textContent = "Opening signup camera...";
    await openStream(signupCameraPreview, "signup");
    signupMessage.textContent = "Camera opened. Now click Capture Signup Face.";
  } catch (error) {
    signupMessage.textContent = error.message;
  }
});

signupCaptureBtn.addEventListener("click", async () => {
  try {
    signupImage = captureImage(signupCameraPreview, signupCaptureCanvas);
    signupFacePreview.src = signupImage;
    signupDescriptor = await getFaceDescriptor(signupCameraPreview);
    if (!signupDescriptor) {
      throw new Error("No clear face detected. Please keep the face straight and try again.");
    }
    signupFaceStatus.textContent = "Face captured";
    signupMessage.textContent = "Face captured successfully. You can now save the student.";
  } catch (error) {
    signupMessage.textContent = error.message;
  }
});

signupCloseCameraBtn.addEventListener("click", () => {
  closeStream("signup");
  signupMessage.textContent = "Signup camera closed.";
});

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = document.getElementById("signupName").value.trim().toUpperCase();
  const registerNumber = document.getElementById("signupRegisterNumber").value.trim().toUpperCase();
  const dateOfBirth = document.getElementById("signupDob").value;

  if (!name || !registerNumber || !dateOfBirth) {
    signupMessage.textContent = "Enter name, register number, date of birth, and capture the face.";
    return;
  }

  if (!signupDescriptor) {
    signupMessage.textContent = "Capture the student's face before saving.";
    return;
  }

  const students = getStudents();
  const newStudent = { name, registerNumber, dateOfBirth, faceDescriptor: signupDescriptor };
  const existingIndex = students.findIndex((student) => student.registerNumber === registerNumber);

  if (existingIndex >= 0) {
    students[existingIndex] = newStudent;
  } else {
    students.push(newStudent);
  }

  saveStudents(students);
  renderStudents();
  signupForm.reset();
  resetSignupState();
  closeStream("signup");
  signupMessage.textContent = "Student details and face were saved successfully.";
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
    attendanceMessage.textContent = "Location captured successfully.";
  } catch (error) {
    attendanceMessage.textContent = error.message;
  }
});

openCameraBtn.addEventListener("click", async () => {
  try {
    attendanceMessage.textContent = "Opening sign in camera...";
    await openStream(cameraPreview, "signin");
    attendanceMessage.textContent = "Camera opened. Now click Capture And Match Face.";
  } catch (error) {
    attendanceMessage.textContent = error.message;
  }
});

captureBtn.addEventListener("click", async () => {
  try {
    const student = findStudent(attendanceRegisterNumber.value);
    if (!student) {
      throw new Error("Register number not found.");
    }

    signinImage = captureImage(cameraPreview, captureCanvas);
    facePreview.src = signinImage;
    signinDescriptor = await getFaceDescriptor(cameraPreview);
    if (!signinDescriptor) {
      throw new Error("No clear face detected for sign in.");
    }

    const score = distanceBetween(signinDescriptor, student.faceDescriptor);
    const matched = score <= FACE_MATCH_THRESHOLD;
    faceMatchText.textContent = matched
      ? `Face matched (${score.toFixed(3)})`
      : `Face not matched (${score.toFixed(3)})`;
    attendanceMessage.textContent = matched
      ? "Face matched. You can submit attendance."
      : "Face does not match saved signup face.";
  } catch (error) {
    attendanceMessage.textContent = error.message;
  }
});

closeCameraBtn.addEventListener("click", () => {
  closeStream("signin");
  attendanceMessage.textContent = "Sign in camera closed.";
});

attendanceForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const student = findStudent(attendanceRegisterNumber.value);
  if (!student) {
    attendanceMessage.textContent = "Register number not found.";
    return;
  }

  if (!currentLocation) {
    attendanceMessage.textContent = "Capture location first.";
    return;
  }

  if (!signinDescriptor) {
    attendanceMessage.textContent = "Capture and match face first.";
    return;
  }

  const score = distanceBetween(signinDescriptor, student.faceDescriptor);
  if (score > FACE_MATCH_THRESHOLD) {
    faceMatchText.textContent = `Face not matched (${score.toFixed(3)})`;
    attendanceMessage.textContent = "Face match failed. Attendance not submitted.";
    return;
  }

  const now = new Date();
  const record = {
    name: student.name,
    registerNumber: student.registerNumber,
    date: now.toISOString().slice(0, 10),
    time: now.toLocaleTimeString(),
    latitude: currentLocation.latitude,
    longitude: currentLocation.longitude,
    placeName: currentLocation.placeName,
  };

  const records = getAttendance();
  records.push(record);
  saveAttendance(records);
  renderAttendanceHistory();

  attendanceMessage.textContent = "Attendance submitted successfully.";
  confirmationName.textContent = student.name;
  confirmationMeta.textContent = `Register Number: ${student.registerNumber} | Date: ${record.date} | Time: ${record.time} | ${record.placeName}`;
  confirmationFace.src = signinImage;
  confirmationCard.classList.remove("hidden");

  closeStream("signin");
  attendanceForm.reset();
  attendanceStudentName.textContent = "-";
  attendanceStudentNumber.textContent = "-";
  resetSigninState();
});

exportBtn.addEventListener("click", () => {
  const today = new Date().toISOString().slice(0, 10);
  const dayRecords = getAttendance().filter((record) => record.date === today);

  if (!dayRecords.length) {
    attendanceMessage.textContent = "No attendance found for today.";
    return;
  }

  const rows = [
    ["Name", "Register Number", "Date", "Time", "Latitude", "Longitude", "Place Name"],
    ...dayRecords.map((record) => [
      record.name,
      record.registerNumber,
      record.date,
      record.time,
      record.latitude,
      record.longitude,
      record.placeName,
    ]),
  ];

  const filename = `day_attendance_${today}.csv`;
  downloadCsv(filename, rows);
  attendanceMessage.textContent = `Downloaded ${filename}. Check your browser downloads.`;
});

pdfBtn.addEventListener("click", () => {
  const registerNumber = attendanceRegisterNumber.value.trim().toUpperCase();
  const records = getAttendance();
  const filtered = registerNumber
    ? records.filter((record) => record.registerNumber === registerNumber)
    : records;

  if (!filtered.length) {
    attendanceMessage.textContent = "No monthly attendance records found for this student.";
    return;
  }

  const rows = [
    ["Name", "Register Number", "Date", "Time", "Place Name"],
    ...filtered.map((record) => [
      record.name,
      record.registerNumber,
      record.date,
      record.time,
      record.placeName,
    ]),
  ];

  const filename = registerNumber
    ? `monthly_attendance_${registerNumber}.csv`
    : "monthly_attendance_all.csv";
  downloadCsv(filename, rows);
  attendanceMessage.textContent = `Downloaded ${filename}. Check your browser downloads.`;
});

window.addEventListener("beforeunload", () => {
  closeStream("signin");
  closeStream("signup");
});

setPanel("signin");
resetSigninState();
resetSignupState();
renderStudents();
renderAttendanceHistory();
