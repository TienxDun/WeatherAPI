import CONFIG from './config.js';

const API_KEY = CONFIG.API_KEY;
const BASE_URL = CONFIG.BASE_URL;
const SEARCH_URL = BASE_URL.replace('forecast.json', 'search.json');

const THEME_NAMES = {
    green: 'Buổi sáng',
    blue: 'Ban ngày',
    pink: 'Hoàng hôn',
    dark: 'Ban đêm'
};

function themeForHour(hour) {
    if (hour >= 5 && hour < 11) return 'green';
    if (hour >= 11 && hour < 17) return 'blue';
    if (hour >= 17 && hour < 20) return 'pink';
    return 'dark';
}

const MOON_PHASES = {
    'New Moon': 'Trăng non',
    'Waxing Crescent': 'Trăng lưỡi liềm đầu tháng',
    'First Quarter': 'Trăng bán nguyệt đầu tháng',
    'Waxing Gibbous': 'Trăng khuyết đầu tháng',
    'Full Moon': 'Trăng tròn',
    'Waning Gibbous': 'Trăng khuyết cuối tháng',
    'Last Quarter': 'Trăng bán nguyệt cuối tháng',
    'Waning Crescent': 'Trăng lưỡi liềm cuối tháng'
};

const AQI_LABELS = ['Tốt', 'Trung bình', 'Kém', 'Xấu', 'Rất xấu', 'Nguy hại'];
const THUNDER_CODES = new Set([1087, 1273, 1276, 1279, 1282]);
const SNOW_CODES = new Set([1066, 1069, 1114, 1117, 1204, 1207, 1210, 1213, 1216, 1219, 1222, 1225, 1237, 1249, 1252, 1255, 1258, 1261, 1264]);
const RAIN_CODES = new Set([1063, 1072, 1150, 1153, 1168, 1171, 1180, 1183, 1186, 1189, 1192, 1195, 1198, 1201, 1240, 1243, 1246]);
const FOG_CODES = new Set([1030, 1135, 1147]);

const els = {
    bgLayers: document.querySelectorAll('.bg'),
    themeRadios: document.querySelectorAll('input[name="theme"]'),
    unitButtons: document.querySelectorAll('.unit button'),
    searchForm: document.getElementById('searchForm'),
    cityInput: document.getElementById('cityInput'),
    searchWrap: document.querySelector('.search-wrap'),
    clearCityBtn: document.getElementById('clearCityBtn'),
    getWeatherBtn: document.getElementById('getWeatherBtn'),
    suggest: document.getElementById('suggestList'),
    welcome: document.getElementById('welcomeState'),
    loading: document.getElementById('loading'),
    weather: document.getElementById('weatherResult'),
    extra: document.getElementById('extraInfo'),
    alerts: document.getElementById('alertsResult'),
    forecast: document.getElementById('forecastResult'),
    history: document.getElementById('history'),
    historyEmpty: document.getElementById('historyEmpty'),
    toast: document.getElementById('toast')
};

let isFahrenheit = JSON.parse(localStorage.getItem('weatherUnit')) || false;
let currentWeatherData = null;
let searchHistory = JSON.parse(localStorage.getItem('weatherHistory')) || [];
if (!Array.isArray(searchHistory)) searchHistory = [];
let currentTheme = themeForHour(new Date().getHours());
let requestSeq = 0;
let toastTimer = null;
let suggestionItems = [];
let suggestionQuery = '';
let suggestionActive = -1;
let suggestionSeq = 0;
let suggestionTimer = null;
let suggestionAbort = null;

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
}

function capitalize(text) {
    const s = String(text || '');
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function stripDiacritics(text) {
    return String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D');
}

function locationMatches(query, name) {
    const norm = (v) => stripDiacritics(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const q = norm(query);
    const loc = norm(name);
    if (!q || !loc) return true;
    return loc.includes(q) || q.includes(loc);
}

function parseClock(value) {
    if (!value) return null;
    const m = String(value).trim().match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (h > 23 || min > 59) return null;
    if (m[3]) {
        const period = m[3].toUpperCase();
        if (period === 'AM' && h === 12) h = 0;
        if (period === 'PM' && h !== 12) h += 12;
    }
    return h * 60 + min;
}

function formatClock(minutes) {
    const h = Math.floor(minutes / 60) % 24;
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatUpdated(value) {
    const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})$/);
    if (!m) return value || '';
    return `${m[4].padStart(2, '0')}:${m[5]} · ${m[3]}/${m[2]}/${m[1]}`;
}

function formatAlertTime(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value || '';
    return d.toLocaleString('vi-VN', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
}

function translateApiError(message) {
    if (/No matching location found/i.test(message || '')) {
        return 'Không tìm thấy địa điểm. Kiểm tra lại tên thành phố.';
    }
    if (/API key/i.test(message || '')) return 'API key không hợp lệ hoặc đã hết hạn.';
    return message || 'Không thể tải dữ liệu.';
}

function iconFor(code, isDay) {
    const c = Number(code);
    if (c === 1000) return isDay ? 'sun' : 'moon';
    if (c === 1003) return isDay ? 'cloud-sun' : 'cloud-moon';
    if (c === 1006 || c === 1009) return 'cloud';
    if (FOG_CODES.has(c)) return 'cloud-fog';
    if (THUNDER_CODES.has(c)) return 'cloud-lightning';
    if (SNOW_CODES.has(c)) return 'cloud-snow';
    if (RAIN_CODES.has(c)) return 'cloud-rain';
    return 'cloud';
}

function showToast(message, type = 'success') {
    els.toast.textContent = message;
    els.toast.className = `toast ${type}`;
    requestAnimationFrame(() => els.toast.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3200);
}

function applyTheme(theme, announce = false) {
    currentTheme = theme;
    document.documentElement.dataset.theme = theme;
    els.bgLayers.forEach((bg) => bg.classList.toggle('on', bg.dataset.bg === theme));
    const radio = document.querySelector(`input[name="theme"][value="${theme}"]`);
    if (radio) radio.checked = true;
    if (announce) showToast(`Đã chuyển sang chủ đề ${THEME_NAMES[theme]}`);
}

function renderUnit() {
    els.unitButtons.forEach((btn) => {
        btn.setAttribute('aria-pressed', String((btn.dataset.unit === 'f') === isFahrenheit));
    });
}

function renderHistory() {
    els.history.replaceChildren(...searchHistory.map((city) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-map-pin"/></svg>';
        btn.append(city);
        btn.addEventListener('click', () => fetchWeather(city));
        return btn;
    }));
    els.historyEmpty.hidden = searchHistory.length > 0;
}

function saveToHistory(city) {
    if (!city || searchHistory.includes(city)) return;
    searchHistory.unshift(city);
    if (searchHistory.length > 5) searchHistory.pop();
    localStorage.setItem('weatherHistory', JSON.stringify(searchHistory));
    renderHistory();
}

function setView(state) {
    els.welcome.hidden = state !== 'welcome';
    els.loading.hidden = state !== 'loading';
    els.weather.hidden = state !== 'results';
    if (state !== 'results') {
        els.extra.hidden = true;
        els.alerts.hidden = true;
        els.forecast.hidden = true;
    }
}

function buildDaylightHTML(data) {
    const astro = data.forecast?.forecastday?.[0]?.astro;
    const localTime = (data.location.localtime || '').split(' ')[1] || '';
    const nowMin = parseClock(localTime);
    const sunriseMin = parseClock(astro?.sunrise);
    const sunsetMin = parseClock(astro?.sunset);
    if (nowMin == null || sunriseMin == null || sunsetMin == null || sunsetMin <= sunriseMin) return '';

    const bandLeft = (sunriseMin / 1440) * 100;
    const bandWidth = ((sunsetMin - sunriseMin) / 1440) * 100;
    const duration = sunsetMin - sunriseMin;
    const durationText = `${Math.floor(duration / 60)}g${String(duration % 60).padStart(2, '0')}`;
    const nowPct = Math.max(0, Math.min(100, (nowMin / 1440) * 100));

    return `
        <div class="daylight">
            <div class="dl-head"><span>Quỹ đạo ban ngày</span><b>${durationText}</b></div>
            <div class="track">
                <span class="band" style="left:${bandLeft.toFixed(1)}%;width:${bandWidth.toFixed(1)}%"></span>
                <span class="now${nowPct > 80 ? ' end' : ''}" style="left:${nowPct.toFixed(1)}%"><b>${formatClock(nowMin)}</b></span>
            </div>
            <div class="dl-labels"><span>00:00</span><span style="left:${bandLeft.toFixed(1)}%">${formatClock(sunriseMin)}</span><span style="left:${(bandLeft + bandWidth).toFixed(1)}%">${formatClock(sunsetMin)}</span><span>24:00</span></div>
        </div>`;
}

function buildExtraHTML(data) {
    const current = data.current;
    const astro = data.forecast?.forecastday?.[0]?.astro;
    let html = '';

    const aq = current.air_quality;
    const aqiIndex = aq ? Math.round(Number(aq['us-epa-index'])) : NaN;
    if (aqiIndex >= 1 && aqiIndex <= 6) {
        const segs = Array.from({ length: 6 }, (_, i) => `<i${i < aqiIndex ? ' class="on"' : ''}></i>`).join('');
        const pmRows = [];
        if (typeof aq.pm2_5 === 'number') pmRows.push(`<div class="kv"><dt>PM2.5</dt><dd>${aq.pm2_5.toFixed(1)} µg/m³</dd></div>`);
        if (typeof aq.pm10 === 'number') pmRows.push(`<div class="kv"><dt>PM10</dt><dd>${aq.pm10.toFixed(1)} µg/m³</dd></div>`);
        html += `
            <article class="card glass card-aqi">
                <h3>Chất lượng không khí</h3>
                <div class="vrow"><span class="v">${AQI_LABELS[aqiIndex - 1]}</span><span class="note">Chỉ số ${aqiIndex}/6</span></div>
                <div class="scale seg6" aria-hidden="true">${segs}</div>
                <div class="scale-ends"><span>Tốt</span><span>Nguy hại</span></div>
                ${pmRows.length ? `<dl class="kvs">${pmRows.join('')}</dl>` : ''}
            </article>`;
    }

    const uv = Number(current.uv);
    if (Number.isFinite(uv)) {
        let uvLevel = 1;
        let uvText = 'Thấp';
        if (uv > 2) { uvLevel = 2; uvText = 'Trung bình'; }
        if (uv > 5) { uvLevel = 3; uvText = 'Cao'; }
        if (uv > 7) { uvLevel = 4; uvText = 'Rất cao'; }
        if (uv > 10) { uvLevel = 5; uvText = 'Cực cao'; }
        const segs = Array.from({ length: 5 }, (_, i) => `<i${i < uvLevel ? ' class="on"' : ''}></i>`).join('');
        html += `
            <article class="card glass">
                <h3>Tia cực tím</h3>
                <div class="vrow"><span class="v num">${Math.round(uv)}</span><span class="note">${uvText}</span></div>
                <div class="scale seg5" aria-hidden="true">${segs}</div>
                <div class="scale-ends"><span>Thấp</span><span>Cực cao</span></div>
            </article>`;
    }

    if (astro) {
        const sunTime = (value) => {
            const m = parseClock(value);
            return m != null ? formatClock(m) : esc(value);
        };
        html += `
            <article class="card glass">
                <h3>Mặt trời &amp; mặt trăng</h3>
                <dl class="kvs">
                    <div class="kv"><dt><svg class="ic" aria-hidden="true"><use href="#i-sunrise"/></svg>Mặt trời mọc</dt><dd>${sunTime(astro.sunrise)}</dd></div>
                    <div class="kv"><dt><svg class="ic" aria-hidden="true"><use href="#i-sunset"/></svg>Mặt trời lặn</dt><dd>${sunTime(astro.sunset)}</dd></div>
                    <div class="kv"><dt><svg class="ic" aria-hidden="true"><use href="#i-moon"/></svg>Pha trăng</dt><dd class="word">${esc(MOON_PHASES[astro.moon_phase] || astro.moon_phase)}</dd></div>
                </dl>
            </article>`;
    }

    return html;
}

function buildForecastHTML(data) {
    const days = data.forecast?.forecastday || [];
    if (!days.length) return '';

    const rows = days.map((day, index) => {
        const maxC = isFahrenheit ? day.day.maxtemp_f : day.day.maxtemp_c;
        const minC = isFahrenheit ? day.day.mintemp_f : day.day.mintemp_c;
        return {
            index,
            date: day.date,
            maxT: Math.round(maxC),
            minT: Math.round(minC),
            code: day.day.condition.code,
            text: day.day.condition.text,
            rain: day.day.daily_chance_of_rain ?? 0
        };
    });

    const rowsHTML = rows.map((r) => {
        const d = new Date(`${r.date}T00:00:00`);
        const weekday = r.index === 0
            ? 'Hôm nay'
            : capitalize(d.toLocaleDateString('vi-VN', { weekday: 'long' }));
        const shortDate = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

        return `
            <div class="frow" style="--i:${r.index}">
                <div class="fday"><strong>${esc(weekday)}</strong><span>${shortDate}</span></div>
                <div class="fcond"><svg class="ic" aria-hidden="true"><use href="#i-${iconFor(r.code, true)}"/></svg>${esc(r.text)}</div>
                <div class="frange"><span class="lo"><span class="lab">Thấp </span>${r.minT}°</span><span class="sep">–</span><span class="hi"><span class="lab">Cao </span>${r.maxT}°</span></div>
                <div class="frain"><svg class="ic" aria-hidden="true"><use href="#i-droplets"/></svg><span>${r.rain}%</span></div>
            </div>`;
    }).join('');

    return `
        <div class="fc-head"><h2 id="lb-fc">Dự báo ${days.length} ngày</h2></div>
        <div class="frow fhead" aria-hidden="true"><span>Ngày</span><span>Thời tiết</span><span>Thấp – cao</span><span>Mưa</span></div>
        ${rowsHTML}`;
}

function updateWeatherDisplay(data) {
    const current = data.current;
    const temp = isFahrenheit ? current.temp_f : current.temp_c;
    const unitLabel = isFahrenheit ? '°F' : '°C';
    const country = data.location.country ? `, ${esc(data.location.country)}` : '';

    els.weather.innerHTML = `
        <svg class="glyph" aria-hidden="true"><use href="#i-${iconFor(current.condition.code, Boolean(current.is_day))}"/></svg>
        <h2 class="eyebrow"><svg class="ic" aria-hidden="true"><use href="#i-map-pin"/></svg><span>${esc(data.location.name)}${country}</span></h2>
        <div class="temp" title="${Math.round(temp)}${unitLabel}">${Math.round(temp)}°</div>
        <div class="cond">${esc(current.condition.text)}</div>
        <div class="metas"><span>Độ ẩm ${Math.round(current.humidity)}%</span><span class="mono">Cập nhật ${esc(formatUpdated(current.last_updated))}</span></div>
        ${buildDaylightHTML(data)}`;

    const extraHTML = buildExtraHTML(data);
    els.extra.innerHTML = extraHTML;
    els.extra.hidden = !extraHTML;

    const alerts = data.alerts?.alert || [];
    if (alerts.length) {
        els.alerts.innerHTML = `
            <div class="alerts-head"><svg class="ic" aria-hidden="true"><use href="#i-alert"/></svg><h2>Cảnh báo thời tiết</h2></div>
            ${alerts.map((alert) => `
                <article class="alert-item">
                    <h3>${esc(alert.event || 'Cảnh báo')}</h3>
                    <p class="alert-desc">${esc(alert.desc || '')}</p>
                    <p class="alert-time">Hiệu lực: ${esc(formatAlertTime(alert.effective))} – ${esc(formatAlertTime(alert.expires))}</p>
                </article>`).join('')}`;
        els.alerts.hidden = false;
    } else {
        els.alerts.innerHTML = '';
        els.alerts.hidden = true;
    }

    const forecastHTML = buildForecastHTML(data);
    els.forecast.innerHTML = forecastHTML;
    els.forecast.hidden = !forecastHTML;
}

function setSearchActions() {
    els.clearCityBtn.hidden = !els.cityInput.value;
    els.getWeatherBtn.hidden = !els.cityInput.value.trim();
}

function hideSuggest(clear) {
    clearTimeout(suggestionTimer);
    suggestionSeq++;
    if (suggestionAbort) {
        suggestionAbort.abort();
        suggestionAbort = null;
    }
    if (clear) {
        suggestionItems = [];
        suggestionQuery = '';
        els.suggest.replaceChildren();
    }
    suggestionActive = -1;
    els.suggest.hidden = true;
    els.cityInput.setAttribute('aria-expanded', 'false');
    els.cityInput.removeAttribute('aria-activedescendant');
}

function showSuggestMessage(text) {
    const msg = document.createElement('p');
    msg.className = 'sug-msg';
    msg.textContent = text;
    els.suggest.replaceChildren(msg);
    els.suggest.hidden = false;
    els.cityInput.setAttribute('aria-expanded', 'true');
    els.cityInput.removeAttribute('aria-activedescendant');
}

function setActiveSuggestion(index) {
    suggestionActive = index;
    els.suggest.querySelectorAll('.sug').forEach((row) => {
        const on = Number(row.dataset.index) === index;
        row.classList.toggle('active', on);
        row.setAttribute('aria-selected', String(on));
        if (on) {
            els.cityInput.setAttribute('aria-activedescendant', row.id);
            row.scrollIntoView({ block: 'nearest' });
        }
    });
    if (index < 0) els.cityInput.removeAttribute('aria-activedescendant');
}

function renderSuggest() {
    const rows = suggestionItems.map((item, index) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'sug';
        row.id = `sug-${index}`;
        row.dataset.index = String(index);
        row.tabIndex = -1;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', 'false');
        row.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-map-pin"/></svg>';

        const name = document.createElement('span');
        name.className = 'sug-name';
        name.textContent = item.name;
        row.append(name);

        const meta = [item.region, item.country].filter((v) => v && v !== item.name).join(', ');
        if (meta) {
            const metaEl = document.createElement('span');
            metaEl.className = 'sug-meta';
            metaEl.textContent = meta;
            row.append(metaEl);
        }

        row.addEventListener('mousedown', (e) => e.preventDefault());
        row.addEventListener('click', () => chooseSuggestion(item));
        return row;
    });
    els.suggest.replaceChildren(...rows);
    els.suggest.hidden = false;
    els.cityInput.setAttribute('aria-expanded', 'true');
    setActiveSuggestion(-1);
}

function moveSuggestion(delta) {
    if (!suggestionItems.length) return;
    const next = suggestionActive < 0
        ? (delta > 0 ? 0 : suggestionItems.length - 1)
        : (suggestionActive + delta + suggestionItems.length) % suggestionItems.length;
    setActiveSuggestion(next);
}

function chooseSuggestion(item) {
    els.cityInput.value = item.name;
    setSearchActions();
    hideSuggest(true);
    fetchWeather(item.name);
}

async function loadSuggestions(query) {
    const seq = ++suggestionSeq;
    if (suggestionAbort) suggestionAbort.abort();
    const controller = new AbortController();
    suggestionAbort = controller;
    suggestionItems = [];
    suggestionQuery = query;
    suggestionActive = -1;
    showSuggestMessage('Đang tìm địa điểm…');

    try {
        const ascii = stripDiacritics(query);
        const forms = ascii !== query ? [query, ascii] : [query];
        const lists = await Promise.all(forms.map(async (form) => {
            const params = new URLSearchParams({ key: API_KEY, q: form });
            const response = await fetch(`${SEARCH_URL}?${params}`, { signal: controller.signal });
            return response.json();
        }));
        if (seq !== suggestionSeq) return;
        suggestionAbort = null;

        const seen = new Set();
        const matched = [];
        const raw = [];
        lists.forEach((list) => {
            if (!Array.isArray(list)) return;
            list.forEach((item) => {
                if (!item || seen.has(item.id)) return;
                seen.add(item.id);
                raw.push(item);
                // WeatherAPI resolves accented Vietnamese names to the wrong town, so only keep entries whose name actually matches the typed query or its ASCII form.
                if (locationMatches(query, item.name) || locationMatches(ascii, item.name)) matched.push(item);
            });
        });

        const items = (matched.length ? matched : raw).slice(0, 5);
        if (!items.length) {
            showSuggestMessage('Không tìm thấy địa điểm nào');
            return;
        }
        suggestionItems = items;
        renderSuggest();
    } catch (error) {
        if (error.name === 'AbortError' || seq !== suggestionSeq) return;
        suggestionAbort = null;
        showSuggestMessage('Không tải được gợi ý');
    }
}

function scheduleSuggest() {
    setSearchActions();
    const query = els.cityInput.value.trim();
    clearTimeout(suggestionTimer);
    if (query.length < 2) {
        hideSuggest(true);
        return;
    }
    if (query === suggestionQuery && suggestionItems.length) {
        renderSuggest();
        return;
    }
    suggestionTimer = setTimeout(() => loadSuggestions(query), 260);
}

async function requestForecast(q) {
    const params = new URLSearchParams({
        key: API_KEY,
        q,
        days: '7',
        aqi: 'yes',
        alerts: 'yes',
        lang: 'vi'
    });
    const response = await fetch(`${BASE_URL}?${params}`);
    return response.json();
}

async function fetchWeather(query) {
    const q = String(query ?? '').trim();
    if (!q) {
        showToast('Vui lòng nhập tên thành phố.', 'error');
        els.cityInput.focus();
        return;
    }

    const seq = ++requestSeq;
    hideSuggest(true);
    setView('loading');

    try {
        let data = await requestForecast(q);
        if (seq !== requestSeq) return;

        // WeatherAPI resolves many accented Vietnamese names to the wrong place, so retry the plain-ASCII form when the match looks off.
        const ascii = stripDiacritics(q);
        if (data.location && !data.error && !q.includes(',') && !locationMatches(q, data.location.name) && ascii !== q) {
            const retry = await requestForecast(ascii);
            if (seq !== requestSeq) return;
            if (!retry.error && retry.location && locationMatches(ascii, retry.location.name)) data = retry;
        }

        if (data.error) throw new Error(translateApiError(data.error.message));
        if (!data.location || !data.current) throw new Error('Dữ liệu trả về không hợp lệ.');

        currentWeatherData = data;
        setView('results');
        updateWeatherDisplay(data);
        showToast('Đã tải thời tiết thành công');
        if (!q.includes(',')) saveToHistory(capitalize(q));
    } catch (error) {
        if (seq !== requestSeq) return;
        console.error(error);
        setView('welcome');
        showToast(`Lỗi: ${error.message || 'Không thể tải dữ liệu'}`, 'error');
    }
}

els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    fetchWeather(els.cityInput.value);
});

els.cityInput.addEventListener('input', scheduleSuggest);

els.cityInput.addEventListener('focus', () => {
    const query = els.cityInput.value.trim();
    if (query.length >= 2 && query === suggestionQuery && suggestionItems.length) renderSuggest();
});

els.cityInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const query = els.cityInput.value.trim();
        if (els.suggest.hidden && query.length >= 2 && query === suggestionQuery && suggestionItems.length) renderSuggest();
        if (!els.suggest.hidden && suggestionItems.length) {
            e.preventDefault();
            moveSuggestion(e.key === 'ArrowDown' ? 1 : -1);
        }
        return;
    }
    if (e.key === 'Enter' && !els.suggest.hidden && suggestionActive >= 0 && suggestionItems[suggestionActive]) {
        e.preventDefault();
        chooseSuggestion(suggestionItems[suggestionActive]);
        return;
    }
    if (e.key === 'Escape' && !els.suggest.hidden) {
        e.preventDefault();
        hideSuggest(false);
    }
});

els.clearCityBtn.addEventListener('click', () => {
    els.cityInput.value = '';
    setSearchActions();
    hideSuggest(true);
    els.cityInput.focus();
});

els.searchWrap.addEventListener('focusout', (e) => {
    if (!els.searchWrap.contains(e.relatedTarget)) hideSuggest(false);
});

document.addEventListener('pointerdown', (e) => {
    if (!els.searchWrap.contains(e.target)) hideSuggest(false);
});

els.themeRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
        if (radio.checked) applyTheme(radio.value, true);
    });
});

els.unitButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const next = btn.dataset.unit === 'f';
        if (next === isFahrenheit) return;
        isFahrenheit = next;
        localStorage.setItem('weatherUnit', JSON.stringify(isFahrenheit));
        renderUnit();
        if (currentWeatherData) {
            updateWeatherDisplay(currentWeatherData);
        } else {
            fetchWeather('Ho Chi Minh');
        }
    });
});

document.getElementById('getLocationBtn').addEventListener('click', () => {
    if (!navigator.geolocation) {
        showToast('Trình duyệt không hỗ trợ geolocation.', 'error');
        return;
    }
    showToast('Đang lấy vị trí…');
    navigator.geolocation.getCurrentPosition(
        (position) => fetchWeather(`${position.coords.latitude},${position.coords.longitude}`),
        () => showToast('Không thể lấy vị trí! Vui lòng cho phép truy cập.', 'error')
    );
});

renderUnit();
applyTheme(currentTheme);
renderHistory();
setSearchActions();
setView('welcome');
