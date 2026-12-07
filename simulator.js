"use strict";

const DAYS = 180;
const INITIAL_INFECTIONS = 24;
const HOSPITALIZATION_RATE = 0.045;
const ICU_RATE = 0.08;
const ICU_SHARE_OF_BEDS = 0.12;
const INFECTION_DAYS = 7;

const elements = {
  prevention: document.querySelector("#prevention"),
  preventionToggle: document.querySelector("#prevention-toggle"),
  population: document.querySelector("#population"),
  reproduction: document.querySelector("#reproduction"),
  beds: document.querySelector("#beds"),
  preventionValue: document.querySelector("#prevention-value"),
  populationValue: document.querySelector("#population-value"),
  reproductionValue: document.querySelector("#reproduction-value"),
  bedsValue: document.querySelector("#beds-value"),
  timeline: document.querySelector("#timeline"),
  day: document.querySelector("#current-day"),
  play: document.querySelector("#play-button"),
  reset: document.querySelector("#reset-button"),
  peak: document.querySelector("#peak-value"),
  peakDetail: document.querySelector("#peak-detail"),
  wait: document.querySelector("#wait-value"),
  waitDetail: document.querySelector("#wait-detail"),
  admissions: document.querySelector("#admissions-value"),
  admissionsDetail: document.querySelector("#admissions-detail"),
  occupancy: document.querySelector("#current-occupancy"),
  totalBeds: document.querySelector("#total-beds"),
  hospitalCaption: document.querySelector("#hospital-chart-caption"),
  timelineEvent: document.querySelector("#timeline-event"),
  insight: document.querySelector("#insight-text"),
  epidemicChart: document.querySelector("#epidemic-chart"),
  hospitalChart: document.querySelector("#hospital-chart"),
  epidemicTooltip: document.querySelector("#epidemic-tooltip"),
};

const epidemicContext = elements.epidemicChart.getContext("2d");
const hospitalContext = elements.hospitalChart.getContext("2d");
let currentResults;
let baselineResults;
let selectedDay = 0;
let playbackTimer = null;

function formatNumber(value) {
  return Math.round(value).toLocaleString("es-ES");
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function simulate({ population, reproduction, beds, prevention }) {
  const rng = seededRandom(202406);
  const icuBeds = Math.max(1, Math.round(beds * ICU_SHARE_OF_BEDS));
  const patients = [];
  const wardQueue = [];
  const icuQueue = [];
  let wardHead = 0;
  let icuHead = 0;
  const daily = [];
  let susceptible = population - INITIAL_INFECTIONS;
  let infected = INITIAL_INFECTIONS;
  let recovered = 0;
  let hospitalOccupancy = 0;
  let icuOccupancy = 0;
  let waitingNow = 0;
  let totalArrivals = 0;
  let totalAdmissions = 0;
  let waitHoursTotal = 0;
  let patientsAdmitted = 0;
  let totalPeak = 0;
  let totalWaitPeak = 0;
  let overloadDays = 0;
  let feedback = 0;
  const transmission = (reproduction / INFECTION_DAYS) * (1 - prevention / 100);
  const baseRecovery = 1 / INFECTION_DAYS;

  daily.push({
    infected,
    occupancy: 0,
    icuOccupancy: 0,
    waiting: 0,
    newInfections: 0,
    admitted: 0,
    recovered: 0,
  });

  for (let day = 1; day <= DAYS; day += 1) {
    const newInfections = Math.min(susceptible, transmission * (susceptible / population) * infected);
    const recoveries = Math.min(infected, baseRecovery * (1 - feedback) * infected);
    const expectedAdmissions = newInfections * HOSPITALIZATION_RATE;
    const wholeAdmissions = Math.floor(expectedAdmissions);
    const extraAdmissionHour = Math.floor(rng() * 24);
    const addFractionalAdmission = rng() < expectedAdmissions % 1;

    susceptible -= newInfections;
    infected = Math.max(0, infected + newInfections - recoveries);
    recovered += recoveries;

    for (let hour = 0; hour < 24; hour += 1) {
      const absoluteHour = day * 24 + hour;
      for (let i = patients.length - 1; i >= 0; i -= 1) {
        const patient = patients[i];
        if (patient.dischargeAt <= absoluteHour) {
          hospitalOccupancy -= 1;
          if (patient.icu) icuOccupancy -= 1;
          patients.splice(i, 1);
        }
      }

      const admissionCount = Math.floor(wholeAdmissions / 24) +
        (hour < wholeAdmissions % 24 ? 1 : 0) +
        (hour === extraAdmissionHour && addFractionalAdmission ? 1 : 0);

      totalArrivals += admissionCount;
      for (let index = 0; index < admissionCount; index += 1) {
        const patient = {
          arrivalAt: absoluteHour,
          icu: rng() < ICU_RATE,
        };
        (patient.icu ? icuQueue : wardQueue).push(patient);
      }

      while (hospitalOccupancy < beds) {
        let patient;
        if (icuOccupancy < icuBeds && icuHead < icuQueue.length) {
          patient = icuQueue[icuHead];
          icuHead += 1;
        } else if (wardHead < wardQueue.length) {
          patient = wardQueue[wardHead];
          wardHead += 1;
        } else {
          break;
        }
        const wait = absoluteHour - patient.arrivalAt;
        waitHoursTotal += wait;
        patientsAdmitted += 1;
        totalAdmissions += 1;
        hospitalOccupancy += 1;
        if (patient.icu) icuOccupancy += 1;
        patients.push({
          icu: patient.icu,
          dischargeAt: absoluteHour + (patient.icu ? 12 : 7) * 24,
        });
      }
      const queued = (wardQueue.length - wardHead) + (icuQueue.length - icuHead);
      totalPeak = Math.max(totalPeak, hospitalOccupancy + queued);
      totalWaitPeak = Math.max(totalWaitPeak, queued);
    }

    waitingNow = (wardQueue.length - wardHead) + (icuQueue.length - icuHead);
    if (waitingNow > 0) overloadDays += 1;
    feedback = Math.min(0.35, (waitingNow / Math.max(1, beds)) * 0.18);

    daily.push({
      infected,
      occupancy: hospitalOccupancy,
      icuOccupancy,
      waiting: waitingNow,
      newInfections,
      admitted: totalAdmissions,
      recovered,
    });
  }

  return {
    daily,
    peak: totalPeak,
    averageWait: patientsAdmitted ? waitHoursTotal / patientsAdmitted : 0,
    totalArrivals,
    totalAdmissions,
    endingQueue: waitingNow,
    peakWaiting: totalWaitPeak,
    overloadDays,
  };
}

function updateRangeFill(input) {
  const minimum = Number(input.min);
  const maximum = Number(input.max);
  const percentage = ((Number(input.value) - minimum) / (maximum - minimum)) * 100;
  input.style.setProperty("--range-progress", `${percentage}%`);
}

function updateControlLabels() {
  const prevention = elements.preventionToggle.checked ? Number(elements.prevention.value) : 0;
  elements.preventionValue.textContent = `${prevention}%`;
  elements.preventionValue.style.opacity = elements.preventionToggle.checked ? "1" : ".45";
  elements.prevention.disabled = !elements.preventionToggle.checked;
  elements.populationValue.textContent = formatNumber(elements.population.value);
  elements.reproductionValue.textContent = Number(elements.reproduction.value).toLocaleString("es-ES", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  elements.bedsValue.textContent = formatNumber(elements.beds.value);
  [elements.prevention, elements.population, elements.reproduction, elements.beds].forEach(updateRangeFill);
}

function fitCanvas(canvas, context) {
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(rect.width * ratio));
  const height = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width: rect.width, height: rect.height };
}

function drawAxes(context, width, height, maximum, suffix = "") {
  const pad = { top: 8, right: 8, bottom: 18, left: 42 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  context.font = "9px 'DM Mono', monospace";
  context.textAlign = "right";
  context.textBaseline = "middle";
  for (let index = 0; index <= 3; index += 1) {
    const y = pad.top + (plotHeight * index) / 3;
    const value = maximum * (1 - index / 3);
    context.strokeStyle = "#edf0e9";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(pad.left, y);
    context.lineTo(width - pad.right, y);
    context.stroke();
    context.fillStyle = "#a3ada3";
    context.fillText(`${formatCompact(value)}${suffix}`, pad.left - 7, y);
  }
  context.textAlign = "center";
  context.textBaseline = "top";
  [0, 60, 120, 180].forEach((day) => {
    const x = pad.left + (plotWidth * day) / DAYS;
    context.fillStyle = "#a3ada3";
    context.fillText(`${day}`, x, height - 12);
  });
  return { pad, plotWidth, plotHeight };
}

function formatCompact(value) {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}m`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return `${Math.round(value)}`;
}

function drawLine(context, values, maximum, layout, color, dashed = false) {
  const { pad, plotWidth, plotHeight } = layout;
  context.beginPath();
  values.forEach((value, index) => {
    const x = pad.left + (plotWidth * index) / DAYS;
    const y = pad.top + plotHeight * (1 - Math.min(value, maximum) / maximum);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.strokeStyle = color;
  context.lineWidth = dashed ? 1.5 : 2;
  context.setLineDash(dashed ? [4, 4] : []);
  context.stroke();
  context.setLineDash([]);
}

function drawEpidemicChart() {
  const { width, height } = fitCanvas(elements.epidemicChart, epidemicContext);
  epidemicContext.clearRect(0, 0, width, height);
  const maxCases = Math.max(
    100,
    ...currentResults.daily.map((day) => day.infected),
    ...baselineResults.daily.map((day) => day.infected),
  ) * 1.08;
  const layout = drawAxes(epidemicContext, width, height, maxCases);
  drawLine(epidemicContext, baselineResults.daily.map((day) => day.infected), maxCases, layout, "#b8c0b7", true);
  drawLine(epidemicContext, currentResults.daily.map((day) => day.infected), maxCases, layout, "#5577d8");

  const x = layout.pad.left + (layout.plotWidth * selectedDay) / DAYS;
  epidemicContext.strokeStyle = "rgba(85, 119, 216, .3)";
  epidemicContext.lineWidth = 1;
  epidemicContext.beginPath();
  epidemicContext.moveTo(x, layout.pad.top);
  epidemicContext.lineTo(x, height - layout.pad.bottom);
  epidemicContext.stroke();
  const value = currentResults.daily[selectedDay].infected;
  const y = layout.pad.top + layout.plotHeight * (1 - value / maxCases);
  epidemicContext.fillStyle = "#fff";
  epidemicContext.beginPath();
  epidemicContext.arc(x, y, 4, 0, Math.PI * 2);
  epidemicContext.fill();
  epidemicContext.strokeStyle = "#5577d8";
  epidemicContext.lineWidth = 2;
  epidemicContext.stroke();
}

function drawHospitalChart() {
  const { width, height } = fitCanvas(elements.hospitalChart, hospitalContext);
  hospitalContext.clearRect(0, 0, width, height);
  const beds = Number(elements.beds.value);
  const maxValue = Math.max(beds, ...currentResults.daily.map((day) => day.occupancy + day.waiting)) * 1.08;
  const layout = drawAxes(hospitalContext, width, height, maxValue);
  const capacityY = layout.pad.top + layout.plotHeight * (1 - beds / maxValue);
  hospitalContext.strokeStyle = "#edc2b7";
  hospitalContext.lineWidth = 1;
  hospitalContext.setLineDash([4, 4]);
  hospitalContext.beginPath();
  hospitalContext.moveTo(layout.pad.left, capacityY);
  hospitalContext.lineTo(width - layout.pad.right, capacityY);
  hospitalContext.stroke();
  hospitalContext.setLineDash([]);
  drawLine(hospitalContext, currentResults.daily.map((day) => day.occupancy), maxValue, layout, "#ed745e");
  drawLine(hospitalContext, currentResults.daily.map((day) => day.occupancy + day.waiting), maxValue, layout, "#e4a397", true);
  const x = layout.pad.left + (layout.plotWidth * selectedDay) / DAYS;
  hospitalContext.strokeStyle = "rgba(237, 116, 94, .35)";
  hospitalContext.beginPath();
  hospitalContext.moveTo(x, layout.pad.top);
  hospitalContext.lineTo(x, height - layout.pad.bottom);
  hospitalContext.stroke();
}

function describeDay(day) {
  if (day === 0) return `${formatNumber(INITIAL_INFECTIONS)} casos iniciales`;
  const data = currentResults.daily[day];
  if (data.waiting > 0) return `${formatNumber(data.waiting)} paciente${data.waiting === 1 ? "" : "s"} en espera de cama`;
  if (data.occupancy >= Number(elements.beds.value) * 0.9) return "El hospital se acerca a su capacidad";
  if (data.newInfections < 1) return "El brote está bajo control";
  return `${formatNumber(data.newInfections)} nuevos contagios estimados hoy`;
}

function updateInsight() {
  const prevention = elements.preventionToggle.checked ? Number(elements.prevention.value) : 0;
  const difference = baselineResults.peak - currentResults.peak;
  if (prevention > 0 && difference > 0) {
    elements.insight.textContent =
      `Con ${prevention}% de prevención, el pico baja en ${formatNumber(difference)} pacientes frente a no intervenir. ` +
      (currentResults.peak > Number(elements.beds.value)
        ? `Aun así, se necesitan ${formatNumber(currentResults.peak)} camas y solo hay ${formatNumber(elements.beds.value)}.`
        : `El pico requiere ${formatNumber(currentResults.peak)} camas de las ${formatNumber(elements.beds.value)} disponibles.`);
  } else if (currentResults.peak > Number(elements.beds.value)) {
    elements.insight.textContent =
      `La demanda supera las ${formatNumber(elements.beds.value)} camas disponibles. ` +
      `La cola máxima llega a ${formatNumber(currentResults.peakWaiting)} pacientes; la saturación también retrasa la recuperación.`;
  } else {
    elements.insight.textContent =
      `El pico estimado ocupa ${formatNumber(currentResults.peak)} de ${formatNumber(elements.beds.value)} camas. ` +
      `Prueba reducir la capacidad o desactivar la prevención para explorar otros escenarios.`;
  }
}

function render() {
  const day = currentResults.daily[selectedDay];
  elements.day.textContent = selectedDay;
  elements.timeline.value = selectedDay;
  updateRangeFill(elements.timeline);
  elements.occupancy.textContent = formatNumber(day.occupancy);
  elements.totalBeds.textContent = formatNumber(elements.beds.value);
  const icuBeds = Math.max(1, Math.round(Number(elements.beds.value) * ICU_SHARE_OF_BEDS));
  elements.hospitalCaption.textContent =
    `COLA: ${formatNumber(day.waiting)} · UCI: ${formatNumber(day.icuOccupancy)}/${formatNumber(icuBeds)}`;
  elements.timelineEvent.textContent = describeDay(selectedDay);
  elements.peak.textContent = formatNumber(currentResults.peak);
  const bedsShort = Math.max(0, currentResults.peak - Number(elements.beds.value));
  elements.peakDetail.textContent = bedsShort
    ? `${formatNumber(elements.beds.value)} camas disponibles · faltan ${formatNumber(bedsShort)}`
    : `${Math.round((currentResults.peak / Number(elements.beds.value)) * 100)}% de ${formatNumber(elements.beds.value)} camas`;
  elements.wait.textContent = currentResults.averageWait.toLocaleString("es-ES", {
    maximumFractionDigits: 1,
  });
  elements.waitDetail.textContent = currentResults.peakWaiting
    ? `admitidos · máx. cola ${formatNumber(currentResults.peakWaiting)}`
    : "sin espera para cama";
  elements.admissions.textContent = formatNumber(currentResults.totalArrivals);
  elements.admissionsDetail.textContent =
    `${formatNumber(currentResults.totalAdmissions)} con cama · ${formatNumber(currentResults.endingQueue)} en cola al cierre`;
  drawEpidemicChart();
  drawHospitalChart();
  updateInsight();
}

function recalculate() {
  stopPlayback();
  updateControlLabels();
  const shared = {
    population: Number(elements.population.value),
    reproduction: Number(elements.reproduction.value),
    beds: Number(elements.beds.value),
  };
  const prevention = elements.preventionToggle.checked ? Number(elements.prevention.value) : 0;
  currentResults = simulate({ ...shared, prevention });
  baselineResults = prevention > 0
    ? simulate({ ...shared, prevention: 0 })
    : currentResults;
  selectedDay = Math.min(selectedDay, DAYS);
  render();
}

function stopPlayback() {
  if (playbackTimer !== null) {
    window.clearInterval(playbackTimer);
    playbackTimer = null;
  }
  elements.play.classList.remove("is-playing");
  elements.play.setAttribute("aria-label", "Reproducir simulación");
  elements.play.querySelector(".play-icon").textContent = "▶";
}

function togglePlayback() {
  if (playbackTimer !== null) {
    stopPlayback();
    return;
  }
  if (selectedDay >= DAYS) selectedDay = 0;
  elements.play.classList.add("is-playing");
  elements.play.setAttribute("aria-label", "Pausar simulación");
  elements.play.querySelector(".play-icon").textContent = "Ⅱ";
  playbackTimer = window.setInterval(() => {
    if (selectedDay >= DAYS) {
      stopPlayback();
      return;
    }
    selectedDay += 1;
    render();
  }, 180);
}

function showChartTooltip(event) {
  const bounds = elements.epidemicChart.getBoundingClientRect();
  const left = 42;
  const plotWidth = Math.max(1, bounds.width - left - 8);
  const day = Math.max(0, Math.min(DAYS, Math.round(((event.clientX - bounds.left - left) / plotWidth) * DAYS)));
  const count = currentResults.daily[day].infected;
  elements.epidemicTooltip.textContent = `Día ${day} · ${formatNumber(count)} infectados`;
  elements.epidemicTooltip.style.display = "block";
  elements.epidemicTooltip.style.left = `${Math.max(4, Math.min(bounds.width - 156, event.clientX - bounds.left + 8))}px`;
  elements.epidemicTooltip.style.top = "5px";
}

function hideChartTooltip() {
  elements.epidemicTooltip.style.display = "none";
}

[elements.prevention, elements.population, elements.reproduction, elements.beds].forEach((input) => {
  input.addEventListener("input", recalculate);
});
elements.preventionToggle.addEventListener("change", recalculate);
elements.timeline.addEventListener("input", () => {
  stopPlayback();
  selectedDay = Number(elements.timeline.value);
  render();
});
elements.play.addEventListener("click", togglePlayback);
elements.reset.addEventListener("click", () => {
  stopPlayback();
  selectedDay = 0;
  render();
});
elements.epidemicChart.addEventListener("pointermove", showChartTooltip);
elements.epidemicChart.addEventListener("pointerleave", hideChartTooltip);
window.addEventListener("resize", () => {
  drawEpidemicChart();
  drawHospitalChart();
});

recalculate();
