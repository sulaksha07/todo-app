let tasks = JSON.parse(localStorage.getItem("tasks")) || [];

function saveTasks() {
    localStorage.setItem("tasks", JSON.stringify(tasks));
}

function formatTime(time24) {
    if (!time24) return "";
    let [hours, minutes] = time24.split(":");
    hours = parseInt(hours, 10);
    let ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${hours}:${minutes} ${ampm}`;
}

function playReminderBeep() {
    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5 note
        gainNode.gain.setValueAtTime(0.15, audioCtx.currentTime);
        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        oscillator.start();
        oscillator.stop(audioCtx.currentTime + 0.4);
    } catch (e) {
        // Audio blocked until user interacts with the page
    }
}

function showReminder(taskText, taskTime) {
    const banner = document.getElementById("reminderBanner");
    const message = document.getElementById("reminderMessage");
    message.textContent = `⏰ Reminder (${formatTime(taskTime)}): "${taskText}" is due!`;
    banner.classList.remove("hidden");
    playReminderBeep();
}

function dismissReminder() {
    document.getElementById("reminderBanner").classList.add("hidden");
}

function renderTasks() {
    let list = document.getElementById("taskList");
    list.innerHTML = "";

    tasks.forEach(function(task, index) {
        let li = document.createElement("li");

        let taskContent = document.createElement("div");
        taskContent.className = "task-content";
        if (task.completed) {
            taskContent.classList.add("completed");
        }

        let span = document.createElement("span");
        span.className = "task-text";
        span.textContent = task.text;
        taskContent.appendChild(span);

        if (task.time) {
            let timeBadge = document.createElement("span");
            timeBadge.className = "task-time";
            timeBadge.textContent = "Due: " + formatTime(task.time);
            taskContent.appendChild(timeBadge);
        }

        if (task.reminder && task.time) {
            let remBadge = document.createElement("span");
            remBadge.className = "reminder-badge";
            remBadge.textContent = task.reminded ? "🔔 Reminded" : "🔔 Reminder On";
            taskContent.appendChild(remBadge);
        }

        taskContent.onclick = function() {
            task.completed = !task.completed;
            saveTasks();
            renderTasks();
        };

        let deleteButton = document.createElement("button");
        deleteButton.textContent = "Delete";
        deleteButton.className = "delete-btn";

        deleteButton.onclick = function() {
            tasks.splice(index, 1);
            saveTasks();
            renderTasks();
        };

        li.appendChild(taskContent);
        li.appendChild(deleteButton);
        list.appendChild(li);
    });
}

function addTask() {
    let input = document.getElementById("taskInput");
    let timeInput = document.getElementById("taskTime");
    let reminderInput = document.getElementById("taskReminder");

    let taskText = input.value.trim();
    let taskTime = timeInput.value;
    let hasReminder = reminderInput.checked;

    if (taskText === "") {
        alert("Please enter a task!");
        return;
    }

    if (hasReminder && !taskTime) {
        alert("Please select a time for completion to set a reminder!");
        return;
    }

    tasks.push({
        text: taskText,
        time: taskTime,
        reminder: hasReminder,
        reminded: false,
        completed: false
    });

    saveTasks();
    renderTasks();

    input.value = "";
    timeInput.value = "";
}

// Check every 5 seconds if any task's completion time matches the current time
setInterval(function() {
    const now = new Date();
    const currentHours = String(now.getHours()).padStart(2, "0");
    const currentMinutes = String(now.getMinutes()).padStart(2, "0");
    const currentTime = `${currentHours}:${currentMinutes}`;

    let updated = false;

    tasks.forEach(function(task) {
        if (task.reminder && !task.reminded && !task.completed && task.time === currentTime) {
            task.reminded = true;
            updated = true;
            showReminder(task.text, task.time);
        }
    });

    if (updated) {
        saveTasks();
        renderTasks();
    }
}, 5000);

renderTasks();
