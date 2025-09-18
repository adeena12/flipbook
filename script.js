// --- PDF Flipbook Viewer with Zoom, Palm Tool & Thumbnails --- //

const urlParams = new URLSearchParams(window.location.search);
const pdfFile = urlParams.get("pdf") || "HZ_NewEditionOf_Sofa.pdf";
const pdfUrl = `pdf/${pdfFile}`;

// Global state
let zoomLevel = 1;
let isPalmMode = false;
let isDragging = false;
let dragStart = { x: 0, y: 0 };
let scrollStart = { x: 0, y: 0 };

let totalPages = 0;
const renderedPages = new Set();
const renderCache = new Map();
const thumbnailsCache = {};
let thumbnailsLoaded = false;
let loadedPdf = null;

const thumbnailsContainer = document.getElementById("thumbnails");
const thumbnailWindowSize = 7;

let originalPageWidth = 375;
let originalPageHeight = 500;
let basePageWidth = originalPageWidth;
let basePageHeight = originalPageHeight;
let aspectRatio = 0;
let currentPageHeight = basePageHeight;

// Utility: debounce
function debounce(func, wait) {
  let timeout;
  return function (...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), wait);
  };
}

// --- PDF Loading --- //
async function loadPDF() {
  try {
    document.getElementById("flipbook-container").style.display = "none";
    document.getElementById("loading").style.display = "block";

    // Load PDF
    loadedPdf = await pdfjsLib.getDocument(pdfUrl).promise;
    totalPages = loadedPdf.numPages;

    // Aspect ratio
    const firstPage = await loadedPdf.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1 });
    aspectRatio = viewport.height / viewport.width;

    // Responsive base size
    const isMobile = window.innerWidth <= 768;
    originalPageWidth = isMobile
      ? Math.min(375, window.innerWidth)
      : Math.min(400, window.innerWidth / 2);
    originalPageHeight = originalPageWidth * aspectRatio;

    basePageWidth = originalPageWidth;
    basePageHeight = originalPageHeight;
    currentPageHeight = basePageHeight;

    // Setup flipbook container
    const flipbook = document.getElementById("flipbook");
    flipbook.innerHTML = "";

    // Create page placeholders
    for (let i = 1; i <= totalPages; i++) {
      const pageDiv = document.createElement("div");
      pageDiv.className = "page";
      pageDiv.id = `page-${i}`;
      flipbook.appendChild(pageDiv);
    }

    // Initialize Turn.js
    const flipbookWidth = isMobile ? basePageWidth : basePageWidth * 2;
    const flipbookHeight = basePageHeight;

    $("#flipbook").turn({
      width: flipbookWidth,
      height: flipbookHeight,
      display: isMobile ? "single" : "double",
      autoCenter: true,
      elevation: 100,
      gradients: true,
      pages: totalPages,
      acceleration: true,
      duration: 800,
      when: {
        turned: async function (e, page) {
          $("#page-num").text(`Page ${page} of ${totalPages}`);
          updateNavButtons(page);
          debouncedRender(page);
          applyZoom();
          if (thumbnailsLoaded) highlightActiveThumbnail(page);
        },
      },
    });

    // Render first page
    await renderPageIfNeeded(1);
    updateNavButtons(1);

    // Show viewer
    document.getElementById("loading").style.display = "none";
    document.getElementById("flipbook-container").style.display = "flex";
  } catch (error) {
    document.getElementById("loading").textContent = "Failed to load PDF.";
    console.error("PDF load error:", error);
  }
}

// --- Page Rendering --- //
function getRenderKey(pageNum) {
  return `${pageNum}@${zoomLevel.toFixed(2)}`;
}


async function renderPageIfNeeded(pageNum) {
  const renderKey = getRenderKey(pageNum);
  if (renderCache.has(renderKey)) return;

  try {
    const page = await loadedPdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const devicePixelRatio = window.devicePixelRatio || 1;

    const scaleX = (basePageWidth * zoomLevel) / viewport.width;
    const scaleY = (basePageHeight * zoomLevel) / viewport.height;
    const scale = Math.min(scaleX, scaleY);

    const scaledViewport = page.getViewport({
      scale: scale * devicePixelRatio,
    });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    canvas.width = scaledViewport.width;
    canvas.height = scaledViewport.height;

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    await page.render({ canvasContext: context, viewport: scaledViewport })
      .promise;

    const container = document.getElementById(`page-${pageNum}`); // ✅

    container.innerHTML = "";
    container.appendChild(canvas);

    canvas.style.width = `${basePageWidth * zoomLevel}px`;
canvas.style.height = `${basePageHeight * zoomLevel}px`;


    renderCache.set(renderKey, true);
    renderedPages.add(pageNum);
  } catch (err) {
    console.warn(`Failed to render page ${pageNum}`, err);

  }
}

const debouncedRender = debounce(async function (page) {
  await renderPageIfNeeded(page);
  if (page > 1) renderPageIfNeeded(page - 1);
  if (page < totalPages) renderPageIfNeeded(page + 1);
}, 100);

// --- Zoom System --- //
function applyZoom() {
  const flipbook = document.getElementById("flipbook");
  
  // Calculate the center of the flipbook
  const centerX = flipbook.offsetWidth / 2;
  const centerY = flipbook.offsetHeight / 2;

  // Apply zoom with transform-origin set to the center
  flipbook.style.transform = `scale(${zoomLevel})`;
  flipbook.style.transformOrigin = `${centerX}px ${centerY}px`;

  document.getElementById("zoom-display").textContent =
    `Zoom: ${Math.round(zoomLevel * 100)}%`;

  updateMiniMap();
}

function zoomIn() {
  zoomLevel = Math.min(zoomLevel + 0.25, 3);
  applyZoom();
}

function zoomOut() {
  zoomLevel = Math.max(zoomLevel - 0.25, 1);
  applyZoom();
}

function resetZoom() {
  zoomLevel = 1;
  applyZoom();
}

$("#flipbook").on("dblclick", function () {
  zoomLevel = zoomLevel === 1 ? 2 : 1;
  if (zoomLevel === 1) {
    $("#flipbook-container").scrollTop(0).scrollLeft(0);
  }
  applyZoom();
});

// --- Palm Tool --- //
function togglePalm() {
  isPalmMode = !isPalmMode;
  const palmBtn = document.getElementById("palmBtn");
  if (isPalmMode) {
    document.getElementById("flipbook-container").style.cursor = "grab";
    palmBtn.style.color = "#8A6FB3";
  } else {
    document.getElementById("flipbook-container").style.cursor = "default";
    palmBtn.style.color = "inherit";
  }
}

// Drag to pan
const container = document.getElementById("flipbook-container");
container.addEventListener("mousedown", (e) => {
  if (!isPalmMode || zoomLevel === 1) return;
  isDragging = true;
  container.classList.add("grab-active");
  dragStart = { x: e.clientX, y: e.clientY };
  scrollStart = { x: container.scrollLeft, y: container.scrollTop };
});
container.addEventListener("mousemove", (e) => {
  if (!isDragging) return;
  const dx = e.clientX - dragStart.x;
  const dy = e.clientY - dragStart.y;
  container.scrollLeft = scrollStart.x - dx;
  container.scrollTop = scrollStart.y - dy;
  updateMiniMap();
});
container.addEventListener("mouseup", () => {
  isDragging = false;
  container.classList.remove("grab-active");
});
container.addEventListener("mouseleave", () => {
  isDragging = false;
  container.classList.remove("grab-active");
});

// --- Mini Map --- //
function updateMiniMap() {
  const miniMap = document.getElementById("mini-map");
  const viewportBox = document.getElementById("mini-map-viewport");

  if (zoomLevel === 1) {
    miniMap.style.display = "none";
    return;
  }
  miniMap.style.display = "block";

  const container = document.getElementById("flipbook-container");
  const flipbook = document.getElementById("flipbook");

  const ratioX = miniMap.clientWidth / (flipbook.scrollWidth * zoomLevel);
  const ratioY = miniMap.clientHeight / (flipbook.scrollHeight * zoomLevel);

  viewportBox.style.width = container.clientWidth * ratioX + "px";
  viewportBox.style.height = container.clientHeight * ratioY + "px";
  viewportBox.style.left = container.scrollLeft * ratioX + "px";
  viewportBox.style.top = container.scrollTop * ratioY + "px";
}

// --- Navigation --- //
function updateNavButtons(page) {
  document.getElementById("prevBtn").disabled = page === 1;
  document.getElementById("firstBtn").disabled = page === 1;
  document.getElementById("nextBtn").disabled = page === totalPages;
  document.getElementById("lastBtn").disabled = page === totalPages;
}

function goToPage(pageNum) {
  const isMobile = window.innerWidth <= 768;
  const targetPage = isMobile
    ? pageNum
    : pageNum === 1
    ? 1
    : pageNum % 2 === 0
    ? pageNum
    : pageNum - 1;

  $("#flipbook").turn("page", targetPage);

  setTimeout(() => {
    debouncedRender(targetPage);
    highlightActiveThumbnail(pageNum);
  }, 400);
}
function goToNextPage() {
  $("#flipbook").turn("next");
}
function goToPreviousPage() {
  $("#flipbook").turn("previous");
}
function goToLastPage() {
  $("#flipbook").turn("page", totalPages);
}

// --- Thumbnails --- //
async function toggleThumbnails() {
  const currentZoom = zoomLevel;  // Save the current zoom level before toggling

  const thumbnails = $("#thumbnails");
  const flipbookContainer = $("#flipbook-container");
  const flipbook = $("#flipbook");

  // Slide toggle the thumbnails container
  thumbnails.slideToggle(400, async () => {
    const isVisible = thumbnails.is(":visible");

    if (isVisible) {
      flipbookContainer.addClass("thumbnails-visible");
    } else {
      flipbookContainer.removeClass("thumbnails-visible");
    }

    // Adjust the flipbook display based on screen size (mobile or desktop)
    const isMobile = window.innerWidth <= 768;
    const displayMode = isMobile ? "single" : "double";
    flipbook.turn("display", displayMode);

    const width = isMobile ? basePageWidth : basePageWidth * 2;
    const height = basePageHeight;
    flipbookContainer.css({
      width: `${width}px`,
      height: `${height}px`
    });

    flipbook.turn("size", width, height);

    // Re-render the pages based on the current page
    renderedPages.clear();
    renderCache.clear();
    document.querySelectorAll(".page").forEach((el) => (el.innerHTML = ""));

    const currentPage = flipbook.turn("page");
    debouncedRender(currentPage);

    // Load thumbnails if not already loaded
    if (isVisible && !thumbnailsLoaded) {
      thumbnailsLoaded = true;
      await loadAllThumbnails();
    }
    zoomLevel = currentZoom;  
    applyZoom();  
  });
}


async function generateThumbnail(pageNum) {
  if (thumbnailsCache[pageNum]) return thumbnailsCache[pageNum];

  try {
    const page = await loadedPdf.getPage(pageNum);
    const baseScale = 0.2;
    const devicePixelRatio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: baseScale * devicePixelRatio });

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    await page.render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise;

    const dataUrl = canvas.toDataURL();
    thumbnailsCache[pageNum] = dataUrl;
    return dataUrl;
  } catch (err) {
    console.warn(`Thumbnail render failed for page ${pageNum}`, err);

    return null;
  }
}

function addThumbnail(pageNum, thumbUrl) {
  if (
    !thumbUrl ||
    document.querySelector(`#thumbnails img[data-page="${pageNum}"]`)
  )
    return;

  const img = document.createElement("img");
  img.src = thumbUrl;
  img.title = `Page ${pageNum}`;
  img.alt = `Thumbnail of page ${pageNum}`;
  img.dataset.page = pageNum;
  img.setAttribute("role", "button");
  img.setAttribute("aria-label", `Go to page ${pageNum}`);
  img.onclick = () => goToPage(pageNum);
  thumbnailsContainer.appendChild(img);
}


const THUMBNAILS_BATCH_SIZE = 5;
let thumbnailsRenderedCount = 0;

async function loadThumbnailsBatch() {
  const batchEnd = Math.min(
    totalPages,
    thumbnailsRenderedCount + THUMBNAILS_BATCH_SIZE,
  );

  for (let i = thumbnailsRenderedCount + 1; i <= batchEnd; i++) {
    const thumbUrl = await generateThumbnail(i);
    addThumbnail(i, thumbUrl);
  }

  thumbnailsRenderedCount = batchEnd;

  if (thumbnailsRenderedCount < totalPages) {
    setTimeout(loadThumbnailsBatch, 300);
  }
}

async function loadAllThumbnails() {
  thumbnailsContainer.innerHTML = "";
  thumbnailsContainer.style.display = "flex";
  thumbnailsRenderedCount = 0;
  await loadThumbnailsBatch();
}

function highlightActiveThumbnail(pageNum) {
  document.querySelectorAll("#thumbnails img").forEach((img) => {
    const isActive = img.dataset.page == pageNum;
    img.classList.toggle("active-thumb", isActive);
    if (isActive) img.scrollIntoView({ behavior: "smooth", inline: "center" });
  });
}

// --- Resize Handler --- //
window.addEventListener("resize", () => {
  const isMobile = window.innerWidth <= 768;
  const displayMode = isMobile ? "single" : "double";
  $("#flipbook").turn("display", displayMode);

  basePageWidth = isMobile
    ? Math.min(375, window.innerWidth)
    : Math.min(400, window.innerWidth / 2);
  basePageHeight = basePageWidth * aspectRatio;

  const flipbookWidth = isMobile ? basePageWidth : basePageWidth * 2;
  const flipbookHeight = basePageHeight * zoomLevel;

  $("#flipbook").turn("size", flipbookWidth, flipbookHeight);

  const currentPage = $("#flipbook").turn("page");
  debouncedRender(currentPage);
});
//Mouse wheel scroll
$(document).on('wheel', '#flipbook-container', function (e) {
    e.preventDefault();
    if (e.originalEvent.deltaY > 0) {
        $('#flipbook').turn('next');
    } else {
        $('#flipbook').turn('previous');
    }
});

// Click left/right to flip
$('#flipbook').on('click', function (e) {
    if (isPalmMode || zoomLevel > 1) {
        // Prevent page flip if in Palm Mode or Zoomed In
        e.preventDefault();
        return;
    }

    const offset = $(this).offset();
    const clickX = e.pageX - offset.left;
    const width = $(this).width();

    if (clickX > width / 2) {
        $(this).turn('next');
    } else {
        $(this).turn('previous');
    }
});



// --- Init --- //
document.getElementById("prev-bar").addEventListener("click", goToPreviousPage);
document.getElementById("next-bar").addEventListener("click", goToNextPage);

loadPDF();