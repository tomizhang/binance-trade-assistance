<template>
  <div class="app-layout">
    <div class="sidebar">
      <div class="sidebar-header">
        <div class="market-toggle">
          <button 
            v-for="type in marketTypes" 
            :key="type.value"
            :class="{ active: currentMarketType === type.value }"
            @click="changeMarketType(type.value)"
          >
            {{ type.label }}
          </button>
        </div>
        <input type="text" v-model="searchQuery" placeholder="搜索币种..." class="search-input" />
      </div>
      
      <div class="list-header">
        <div @click="setSort('symbol')" class="col-name">币种 <span class="sort-icon">{{ getSortIcon('symbol') }}</span></div>
        <div @click="setSort('price')" class="col-price">最新价 <span class="sort-icon">{{ getSortIcon('price') }}</span></div>
        <div @click="setSort('change')" class="col-change">涨跌 <span class="sort-icon">{{ getSortIcon('change') }}</span></div>
        <div @click="setSort('volume')" class="col-vol">成交额 <span class="sort-icon">{{ getSortIcon('volume') }}</span></div>
      </div>

      <div class="coin-list">
        <div v-if="isListLoading" class="loading-text">加载行情中...</div>
        <div 
          v-else
          v-for="coin in sortedCoinList" 
          :key="coin.symbol"
          class="coin-item" 
          :class="{ active: currentSymbol === coin.symbol }"
          @click="changeSymbol(coin.symbol)"
        >
          <div class="col-name">
            <span class="base-asset">{{ coin.base }}</span>
            <span class="quote-asset">/{{ coin.quote }}</span>
          </div>
          <div class="col-price" :class="getColor(coin.changePercent)">{{ formatPrice(coin.price) }}</div>
          <div class="col-change" :class="getColor(coin.changePercent)">{{ coin.changePercent }}%</div>
          <div class="col-vol">{{ formatVolume(coin.volume) }}</div>
        </div>
      </div>
    </div>

    <div class="main-content">
      <div class="toolbar header-bar">
        <div class="left-group">
          <div class="symbol-title">{{ currentSymbol }}</div>
          
          <div class="period-group">
            <button
              v-for="p in shortcutPeriods"
              :key="p.key"
              :class="{ active: currentPeriodKey === p.key }"
              @click="changePeriod(p)"
            >
              {{ p.label }}
            </button>

            <div class="custom-period-select">
              <select :value="isShortcut(currentPeriodKey) ? '' : currentPeriodKey" @change="handleCustomPeriodChange">
                <option value="" disabled>更多</option>
                <option 
                  v-for="p in dropdownPeriods" 
                  :key="p.key" 
                  :value="p.key"
                >
                  {{ p.label }}
                </option>
              </select>
              <span v-if="!isShortcut(currentPeriodKey)" class="current-custom-label">
                {{ getPeriodLabel(currentPeriodKey) }}
              </span>
            </div>
          </div>
        </div>

        <div class="right-group">
           <div class="control-item">
             <label class="checkbox-label">
               <input type="checkbox" v-model="showPeaks" @change="handlePeaksToggle"> 
               <span>高低点</span>
             </label>
           </div>
           
           <div class="control-item" v-if="showPeaks">
             <label class="checkbox-label" style="margin-left: 5px;">
               <input type="checkbox" v-model="showTrendLines" @change="updateTrendLineVisibility"> 
               <span>趋势线</span>
             </label>
           </div>
           
           <div class="divider"></div>

           <div class="control-item">
             <label class="checkbox-label" title="成交量爆量反转信号">
               <input type="checkbox" v-model="showVolReversal" @change="handleVolReversalToggle"> 
               <span>量反转</span>
             </label>
           </div>

           <div class="control-item" v-if="showVolReversal" style="gap: 6px;">
             <div class="param-box">
                <span class="input-label" title="均线周期">MA</span>
                <input type="number" v-model.number="volReversalPeriod" min="5" step="1" @change="triggerVolCalculation" class="small-input" style="width: 35px;">
             </div>

             <select v-model="volMode" @change="triggerVolCalculation" class="mode-select">
                 <option value="fixed">固定</option>
                 <option value="dynamic">Z值</option>
             </select>

             <div class="param-box">
                <template v-if="volMode === 'dynamic'">
                    <span class="input-label" title="Z-Score阈值 (推荐 2.5-3.5)">Z</span>
                    <input type="number" v-model.number="volZThreshold" step="0.1" min="1.0" @change="triggerVolCalculation" class="small-input" title="Z-Score">
                </template>
                <template v-else>
                    <span class="input-label" title="平均量倍数">X</span>
                    <input type="number" v-model.number="volReversalMult" min="1.1" step="0.1" @change="triggerVolCalculation" class="small-input" title="倍数">
                </template>
             </div>
           </div>

           <div class="divider"></div>

           <div class="indicator-group">
             <label class="checkbox-label" title="成交量">
               <input type="checkbox" v-model="showVolume" @change="handleSubChartToggle"> 
               <span>Vol</span>
             </label>
             <label class="checkbox-label" title="成交笔数">
               <input type="checkbox" v-model="showTradeCount" @change="handleSubChartToggle"> 
               <span>Count</span>
             </label>
             <label class="checkbox-label" title="主动买入量">
               <input type="checkbox" v-model="showTakerBase" @change="handleSubChartToggle"> 
               <span>BuyBase</span>
             </label>
             <label class="checkbox-label" title="主动买入金额">
               <input type="checkbox" v-model="showTakerQuote" @change="handleSubChartToggle"> 
               <span>BuyQuote</span>
             </label>
           </div>
           
           <span v-if="isCalculating" class="status status-calculating">计算中...</span>
           <span v-if="isLoadingChart" class="status status-loading">加载中...</span>
           <span class="status" :class="getStatusClass(wsState)">{{ wsStateText }}</span>
        </div>
      </div>

      <div class="chart-wrapper">
        <div ref="chartContainer" class="chart-container"></div>
        <div class="floating-legend">
          <div class="legend-row">
            <span class="l-label">O</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.open }}</span>
            <span class="l-label">H</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.high }}</span>
            <span class="l-label">L</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.low }}</span>
            <span class="l-label">C</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.close }}</span>
            <span class="l-label">涨跌</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.changeP }}%</span>
          </div>
          <div class="legend-row sub-legends">
            <span v-if="showVolume">Vol: <span class="l-val">{{ formatVolume(candleInfo.volume) }}</span></span>
            <span v-if="showTradeCount">Count: <span class="l-val" style="color:#a485ff">{{ formatVolume(candleInfo.tradeCount) }}</span></span>
            <span v-if="showTakerBase">BuyBase: <span class="l-val" style="color:#2962ff">{{ formatVolume(candleInfo.takerBase) }}</span></span>
            <span v-if="showTakerQuote">BuyQuote: <span class="l-val" style="color:#ff6d00">{{ formatVolume(candleInfo.takerQuote) }}</span></span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { createChart, ColorType, CrosshairMode } from 'lightweight-charts';
import PeakWorker from './js/peak.worker.js?worker';

// --- 配置常量 ---
const MARKET_CONFIG = {
  spot: {
    type: 'spot',
    apiPrefix: 'https://api.binance.com/api/v3',
    wsApi: 'wss://ws-api.binance.com:443/ws-api/v3',
    wsStream: 'wss://stream.binance.com:9443/ws',
  },
  future: {
    type: 'future',
    apiPrefix: 'https://fapi.binance.com/fapi/v1',
    restKlines: 'https://fapi.binance.com/fapi/v1/klines',
    wsStream: 'wss://fstream.binance.com/ws',
  }
};

const ALL_INTERVALS = [
  { label: '1秒', key: '1s', binanceParam: '1s', markets: ['spot'] },
  { label: '1分', key: '1m', binanceParam: '1m', markets: ['spot', 'future'] },
  { label: '3分', key: '3m', binanceParam: '3m', markets: ['spot', 'future'] },
  { label: '5分', key: '5m', binanceParam: '5m', markets: ['spot', 'future'] },
  { label: '15分', key: '15m', binanceParam: '15m', markets: ['spot', 'future'] },
  { label: '30分', key: '30m', binanceParam: '30m', markets: ['spot', 'future'] },
  { label: '1小时', key: '1h', binanceParam: '1h', markets: ['spot', 'future'] },
  { label: '2小时', key: '2h', binanceParam: '2h', markets: ['spot', 'future'] },
  { label: '4小时', key: '4h', binanceParam: '4h', markets: ['spot', 'future'] },
  { label: '6小时', key: '6h', binanceParam: '6h', markets: ['spot', 'future'] },
  { label: '8小时', key: '8h', binanceParam: '8h', markets: ['spot', 'future'] },
  { label: '12小时', key: '12h', binanceParam: '12h', markets: ['spot', 'future'] },
  { label: '日线', key: '1d', binanceParam: '1d', markets: ['spot', 'future'] },
  { label: '3日', key: '3d', binanceParam: '3d', markets: ['spot', 'future'] },
  { label: '周线', key: '1w', binanceParam: '1w', markets: ['spot', 'future'] },
  { label: '月线', key: '1M', binanceParam: '1M', markets: ['spot', 'future'] },
];

const SHORTCUT_KEYS = ['1s', '1m', '15m', '1h', '4h', '1d'];
const marketTypes = [{ label: '现货', value: 'spot' }, { label: 'U本位合约', value: 'future' }];

// --- 状态变量 ---
const chartContainer = ref(null);
let chart = null;
let candlestickSeries = null;
let volumeSeries = null;
let tradeCountSeries = null;
let takerBaseSeries = null;
let takerQuoteSeries = null;
let trendSeriesPool = [];
let apiSocket = null; 
let streamSocket = null; 
let activeRequestId = 0;
const requestResolvers = new Map();

// 列表 & 基础 UI 状态
const coinList = ref([]);
const isListLoading = ref(false);
const searchQuery = ref('');
const sortKey = ref('volume');
const sortDesc = ref(true);
const currentMarketType = ref('spot');
const currentSymbol = ref('BTCUSDT');
const currentPeriodKey = ref('15m');
const wsState = ref('disconnected');
const isLoadingChart = ref(false);

// 副图显示开关
const showVolume = ref(true);
const showTradeCount = ref(false);
const showTakerBase = ref(false);
const showTakerQuote = ref(false);

let allData = [];
let lastCandle = null;

// Worker 相关: 高低点 & 趋势线
const showPeaks = ref(false); 
const showTrendLines = ref(false); 
const peakThreshold = ref(1.0); // 这里代码留着，worker里改成了简单N日极值法，此参数暂时作为占位或传给Worker扩展用

// Worker 相关: 成交量反转
const showVolReversal = ref(false);
const volReversalPeriod = ref(20);
const volMode = ref('dynamic'); // 'fixed' or 'dynamic'
const volReversalMult = ref(2.5); // 固定倍数
const volZThreshold = ref(3.0);   // 动态Z阈值

// 标记缓存与状态
const isCalculating = ref(false);
let peakWorker = null;
let debounceTimer = null; 
let peakMarkers = [];
let volMarkers = [];

const candleInfo = ref({
  open: '--', high: '--', low: '--', close: '--',
  change: '--', changeP: '--', color: '',
  volume: '--', tradeCount: '--', takerBase: '--', takerQuote: '--'
});

// --- 计算属性 ---
const wsStateText = computed(() => wsState.value === 'connected' ? '实时' : '离线');
const getStatusClass = (s) => s === 'connected' ? 'status-live' : 'status-offline';
const getColor = (val) => val >= 0 ? 'text-up' : 'text-down';
const formatPrice = (p) => p < 1 ? p.toFixed(4) : p.toFixed(2);
const formatVolume = (val) => {
  if (val === '--') return '--';
  if (val >= 100000000) return (val / 100000000).toFixed(2) + '亿';
  if (val >= 10000) return (val / 10000).toFixed(2) + '万';
  if(typeof(val) == 'number') return val.toFixed(0);
  return val
};
const availablePeriods = computed(() => ALL_INTERVALS.filter(p => p.markets.includes(currentMarketType.value)));
const shortcutPeriods = computed(() => availablePeriods.value.filter(p => SHORTCUT_KEYS.includes(p.key)));
const dropdownPeriods = computed(() => availablePeriods.value.filter(p => !SHORTCUT_KEYS.includes(p.key)));
const isShortcut = (key) => SHORTCUT_KEYS.includes(key);
const getPeriodLabel = (key) => ALL_INTERVALS.find(p => p.key === key)?.label || key;
const sortedCoinList = computed(() => {
  let list = coinList.value.filter(c => c.symbol.includes(searchQuery.value.toUpperCase()));
  list.sort((a, b) => {
    let valA = a[sortKey.value], valB = b[sortKey.value];
    if (sortKey.value !== 'symbol') { valA = parseFloat(valA); valB = parseFloat(valB); }
    if (valA < valB) return sortDesc.value ? 1 : -1;
    if (valA > valB) return sortDesc.value ? -1 : 1;
    return 0;
  });
  return list;
});
const getSortIcon = (key) => sortKey.value !== key ? '⬍' : sortDesc.value ? '⬇' : '⬆';
const setSort = (key) => {
  if (sortKey.value === key) sortDesc.value = !sortDesc.value;
  else { sortKey.value = key; sortDesc.value = true; }
};

// --- Worker & 标记逻辑 ---
const initWorker = () => {
    if (peakWorker) return;
    peakWorker = new PeakWorker();
    peakWorker.onmessage = (e) => {
        isCalculating.value = false;
        const { type, peaks, valleys, lines, markers, message } = e.data;
        
        if (type === 'success') {
            // 处理高低点
            updatePeakMarkers(peaks, valleys);
            if (showTrendLines.value && lines && lines.length > 0) drawMultipleTrendLines(lines);
            else clearTrendLines();
        } 
        else if (type === 'volSuccess') {
            // 处理成交量反转
            volMarkers = markers || [];
            combineAndSetMarkers();
        }
        else if (type === 'error') {
             console.error('Worker Error:', message);
        }
    };
};

const combineAndSetMarkers = () => {
    if (!candlestickSeries) return;
    const allMarkers = [...peakMarkers, ...volMarkers];
    allMarkers.sort((a, b) => a.time - b.time);
    candlestickSeries.setMarkers(allMarkers);
};

// 触发高低点计算
const triggerPeakCalculation = () => {
    if (!showPeaks.value || allData.length < 10) {
        peakMarkers = []; 
        combineAndSetMarkers();
        clearTrendLines();
        return;
    }
    if (!peakWorker) initWorker();
    isCalculating.value = true;
    const times = allData.map(d => d.time);
    const highs = allData.map(d => d.high);
    const lows = allData.map(d => d.low);
    // 传给worker type='calculate'
    peakWorker.postMessage({
        type: 'calculate',
        times, highs, lows
    });
};

// 触发成交量反转计算
const triggerVolCalculation = () => {
    if (!showVolReversal.value || allData.length < volReversalPeriod.value) {
        volMarkers = [];
        combineAndSetMarkers();
        return;
    }
    if (!peakWorker) initWorker();
    isCalculating.value = true;
    
    const times = allData.map(d => d.time);
    const opens = allData.map(d => d.open);
    const closes = allData.map(d => d.close);
    const volumes = allData.map(d => d.value);

    const thresholdVal = volMode.value === 'dynamic' ? volZThreshold.value : volReversalMult.value;

    peakWorker.postMessage({
        type: 'calculateVol',
        times, opens, closes, volumes,
        period: volReversalPeriod.value,
        mode: volMode.value,      
        threshold: thresholdVal 
    });
};

const debouncedCalculation = () => {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { 
      if(showPeaks.value) triggerPeakCalculation(); 
      if(showVolReversal.value) triggerVolCalculation();
  }, 500); 
};

// Toggle Handlers
const handlePeaksToggle = () => { showPeaks.value ? triggerPeakCalculation() : (peakMarkers = [], combineAndSetMarkers(), clearTrendLines()); };
const updateTrendLineVisibility = () => { showTrendLines.value ? triggerPeakCalculation() : clearTrendLines(); };
const handleVolReversalToggle = () => { showVolReversal.value ? triggerVolCalculation() : (volMarkers = [], combineAndSetMarkers()); };

// --- 图表绘制辅助 ---
const updatePeakMarkers = (peakIndexes, valleyIndexes) => {
    peakMarkers = [];
    peakIndexes.forEach(idx => { if (allData[idx]) peakMarkers.push({ time: allData[idx].time, position: 'aboveBar', color: '#e91e63', shape: 'arrowDown', text: 'Top', size: 0.5 }); });
    valleyIndexes.forEach(idx => { if (allData[idx]) peakMarkers.push({ time: allData[idx].time, position: 'belowBar', color: '#2196F3', shape: 'arrowUp', text: 'Bot', size: 0.5 }); });
    combineAndSetMarkers();
};

const clearTrendLines = () => {
    if (!chart) return;
    trendSeriesPool.forEach(series => chart.removeSeries(series));
    trendSeriesPool = [];
};

const drawMultipleTrendLines = (linesData) => {
    if (!chart) return;
    while (trendSeriesPool.length > linesData.length) {
        const series = trendSeriesPool.pop();
        chart.removeSeries(series);
    }
    linesData.forEach((lineObj, index) => {
        let series;
        if (index < trendSeriesPool.length) series = trendSeriesPool[index];
        else {
            series = chart.addLineSeries({ lineWidth: 1, crosshairMarkerVisible: false, lastValueVisible: false, priceLineVisible: false });
            trendSeriesPool.push(series);
        }
        series.applyOptions({ color: lineObj.type === 'resistance' ? '#F6465D' : '#0ECB81', lineStyle: 0, lineWidth: 1 });
        series.setData(lineObj.data);
    });
};

// --- API & WebSocket ---
const fetchHistoryData = async (periodConfig, endTime = null) => {
  try {
    isLoadingChart.value = true;
    const config = MARKET_CONFIG[currentMarketType.value];
    const limit = 500;
    const interval = periodConfig.binanceParam; 
    let rawData = [];

    const params = { symbol: currentSymbol.value, interval: interval, limit: limit };
    if (endTime) params.endTime = endTime * 1000 - 1;

    if (config.type === 'future') {
      let url = `${config.restKlines}?symbol=${params.symbol}&interval=${params.interval}&limit=${params.limit}`;
      if (params.endTime) url += `&endTime=${params.endTime}`;
      const res = await fetch(url);
      rawData = await res.json();
    } else {
      rawData = await sendApiRequest('klines', params);
    }

    if (!rawData || !Array.isArray(rawData)) return [];
    
    let formattedData = rawData.map(item => {
      const open = parseFloat(item[1]), close = parseFloat(item[4]);
      const color = close >= open ? 'rgba(14, 203, 129, 0.5)' : 'rgba(246, 70, 93, 0.5)';
      return {
        time: item[0] / 1000,
        open, high: parseFloat(item[2]), low: parseFloat(item[3]), close,
        value: parseFloat(item[5]),
        color: color,
        tradeCount: parseFloat(item[8]),
        takerBase: parseFloat(item[9]),
        takerQuote: parseFloat(item[10])
      };
    });
    return formattedData;
  } catch (e) {
    console.error(e);
    return [];
  } finally {
    isLoadingChart.value = false;
  }
};

const sendApiRequest = async (method, params) => {
  const config = MARKET_CONFIG.spot;
  if (!apiSocket || apiSocket.readyState !== WebSocket.OPEN) {
    await new Promise((resolve) => {
      apiSocket = new WebSocket(config.wsApi);
      apiSocket.onopen = resolve;
      apiSocket.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.id && requestResolvers.has(msg.id)) {
          const { resolve: r } = requestResolvers.get(msg.id);
          r(msg.result);
          requestResolvers.delete(msg.id);
        }
      };
    });
  }
  return new Promise((resolve) => {
    const id = `req-${++activeRequestId}`;
    requestResolvers.set(id, { resolve });
    apiSocket.send(JSON.stringify({ id, method, params }));
  });
};

const startStream = () => {
  if (streamSocket) streamSocket.close();
  const config = MARKET_CONFIG[currentMarketType.value];
  const period = ALL_INTERVALS.find(p => p.key === currentPeriodKey.value);
  if (!period) return;
  const symbol = currentSymbol.value.toLowerCase();
  const streamInterval = period.binanceParam; 
  streamSocket = new WebSocket(`${config.wsStream}/${symbol}@kline_${streamInterval}`);
  wsState.value = 'connecting';
  streamSocket.onopen = () => wsState.value = 'connected';
  streamSocket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.e !== 'kline') return;
    updateChart(msg.k); 
  };
  streamSocket.onclose = () => wsState.value = 'disconnected';
};

const updateChart = (k) => {
  if (allData.length === 0) return;
  const tick = {
    time: k.t / 1000,
    open: parseFloat(k.o), high: parseFloat(k.h), low: parseFloat(k.l), close: parseFloat(k.c),
    value: parseFloat(k.v),
    color: parseFloat(k.c) >= parseFloat(k.o) ? 'rgba(14, 203, 129, 0.5)' : 'rgba(246, 70, 93, 0.5)',
    tradeCount: parseFloat(k.n),
    takerBase: parseFloat(k.V),
    takerQuote: parseFloat(k.Q)
  };

  const lastItem = allData[allData.length - 1];
  const isNew = tick.time > lastItem.time;
  const updateData = isNew ? tick : { ...lastItem, ...tick, high: Math.max(lastItem.high, tick.high), low: Math.min(lastItem.low, tick.low) };
  
  if (isNew) allData.push(updateData);
  else allData[allData.length - 1] = updateData;
  
  candlestickSeries.update(updateData);
  volumeSeries.update(updateData);
  tradeCountSeries.update({ time: updateData.time, value: updateData.tradeCount });
  takerBaseSeries.update({ time: updateData.time, value: updateData.takerBase });
  takerQuoteSeries.update({ time: updateData.time, value: updateData.takerQuote });

  lastCandle = updateData;
  updateTooltip(updateData);
  debouncedCalculation();
};

const handleLoadMore = async () => {
  if (isLoadingChart.value || allData.length === 0) return;
  const logicalRange = chart.timeScale().getVisibleLogicalRange();
  if (logicalRange && logicalRange.from < 10) {
    const period = ALL_INTERVALS.find(p => p.key === currentPeriodKey.value);
    const oldest = allData[0].time;
    const more = await fetchHistoryData(period, oldest);
    if (more.length) {
      allData = [...more, ...allData];
      candlestickSeries.setData(allData);
      volumeSeries.setData(allData);
      tradeCountSeries.setData(allData.map(d => ({ time: d.time, value: d.tradeCount })));
      takerBaseSeries.setData(allData.map(d => ({ time: d.time, value: d.takerBase })));
      takerQuoteSeries.setData(allData.map(d => ({ time: d.time, value: d.takerQuote })));
      debouncedCalculation();
    }
  }
};

const initChart = () => {
  if (chart) return;
  chart = createChart(chartContainer.value, {
    layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#d1d4dc' },
    grid: { vertLines: { color: '#242832' }, horzLines: { color: '#242832' } },
    width: chartContainer.value.clientWidth,
    height: chartContainer.value.clientHeight,
    crosshair: { mode: CrosshairMode.Normal },
    timeScale: { timeVisible: true, secondsVisible: false }, 
  });
  candlestickSeries = chart.addCandlestickSeries({ upColor: '#0ECB81', downColor: '#F6465D', borderVisible: false, wickUpColor: '#0ECB81', wickDownColor: '#F6465D' });
  volumeSeries = chart.addHistogramSeries({ color: '#26a69a', priceFormat: { type: 'volume' }, priceScaleId: 'volume' });
  tradeCountSeries = chart.addHistogramSeries({ color: '#a485ff', priceFormat: { type: 'volume' }, priceScaleId: 'trade-count', visible: false });
  takerBaseSeries = chart.addHistogramSeries({ color: '#2962ff', priceFormat: { type: 'volume' }, priceScaleId: 'taker-base', visible: false });
  takerQuoteSeries = chart.addHistogramSeries({ color: '#ff6d00', priceFormat: { type: 'volume' }, priceScaleId: 'taker-quote', visible: false });

  chart.subscribeCrosshairMove(param => {
    if (param.time) {
      const kData = param.seriesData.get(candlestickSeries);
      if (kData) updateTooltip(kData);
    } else { if (lastCandle) updateTooltip(lastCandle); }
  });
  chart.timeScale().subscribeVisibleLogicalRangeChange(handleLoadMore);
  window.addEventListener('resize', handleResize);
};

const handleSubChartToggle = () => {
  if (!chart) return;
  volumeSeries.applyOptions({ visible: showVolume.value });
  tradeCountSeries.applyOptions({ visible: showTradeCount.value });
  takerBaseSeries.applyOptions({ visible: showTakerBase.value });
  takerQuoteSeries.applyOptions({ visible: showTakerQuote.value });

  const panes = [];
  if (showVolume.value) panes.push('volume');
  if (showTradeCount.value) panes.push('trade-count');
  if (showTakerBase.value) panes.push('taker-base');
  if (showTakerQuote.value) panes.push('taker-quote');

  const paneCount = panes.length;
  let subChartHeight = 0.15;
  if (paneCount > 3) subChartHeight = 0.12; 
  const totalSubHeight = paneCount * subChartHeight;
  
  chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.1, bottom: totalSubHeight } });
  panes.forEach((scaleId, index) => {
    const countBelow = (paneCount - 1) - index;
    const marginBottom = countBelow * subChartHeight;
    const marginTop = 1 - (marginBottom + subChartHeight);
    chart.priceScale(scaleId).applyOptions({ scaleMargins: { top: marginTop, bottom: marginBottom } });
  });
};

const fetchTickerList = async () => {
  isListLoading.value = true;
  try {
    const config = MARKET_CONFIG[currentMarketType.value];
    const url = `${config.apiPrefix}/ticker/24hr`;
    const res = await fetch(url);
    const data = await res.json();
    const formatted = data
      .filter(item => item.symbol.endsWith('USDT'))
      .map(item => ({
        symbol: item.symbol, base: item.symbol.replace('USDT', ''), quote: 'USDT',
        price: parseFloat(item.lastPrice),
        changePercent: parseFloat(item.priceChangePercent).toFixed(2),
        volume: parseFloat(item.quoteVolume),
      }));
    coinList.value = formatted;
  } catch (e) { console.error("Fetch Ticker Error", e); } finally { isListLoading.value = false; }
};

const handleResize = () => { if (chart) chart.applyOptions({ width: chartContainer.value.clientWidth, height: chartContainer.value.clientHeight }); };

const reloadChart = async () => {
  [candlestickSeries, volumeSeries, tradeCountSeries, takerBaseSeries, takerQuoteSeries].forEach(s => s && s.setData([]));
  candlestickSeries?.setMarkers([]); 
  peakMarkers = []; volMarkers = [];
  clearTrendLines();
  allData = [];
  
  const period = ALL_INTERVALS.find(p => p.key === currentPeriodKey.value);
  const data = await fetchHistoryData(period);
  if (data.length) {
    allData = data;
    candlestickSeries.setData(data);
    volumeSeries.setData(data);
    tradeCountSeries.setData(data.map(d => ({ time: d.time, value: d.tradeCount })));
    takerBaseSeries.setData(data.map(d => ({ time: d.time, value: d.takerBase })));
    takerQuoteSeries.setData(data.map(d => ({ time: d.time, value: d.takerQuote })));

    chart.timeScale().fitContent();
    lastCandle = data[data.length - 1];
    updateTooltip(lastCandle);
    handleSubChartToggle();
    debouncedCalculation();
    startStream();
  }
};

const changeMarketType = (val) => { 
    currentMarketType.value = val; 
    const currentIsValid = ALL_INTERVALS.find(p => p.key === currentPeriodKey.value && p.markets.includes(val));
    if (!currentIsValid) currentPeriodKey.value = '15m';
    fetchTickerList(); reloadChart(); 
};
const changeSymbol = (symbol) => { currentSymbol.value = symbol; reloadChart(); };
const changePeriod = (p) => { 
    currentPeriodKey.value = p.key; 
    if (chart) chart.timeScale().applyOptions({ secondsVisible: p.key === '1s' });
    reloadChart(); 
};
const handleCustomPeriodChange = (e) => {
    const key = e.target.value;
    if (!key) return;
    const periodObj = ALL_INTERVALS.find(p => p.key === key);
    if (periodObj) changePeriod(periodObj);
};
const updateTooltip = (k) => {
  const change = k.close - k.open;
  const changeP = (change / k.open) * 100;
  const isUp = change >= 0;
  candleInfo.value = {
    open: k.open.toFixed(2), high: k.high.toFixed(2), low: k.low.toFixed(2), close: k.close.toFixed(2),
    change: change.toFixed(2), changeP: changeP.toFixed(2), 
    color: isUp ? 'text-up' : 'text-down',
    volume: k.value,
    tradeCount: k.tradeCount,
    takerBase: k.takerBase,
    takerQuote: k.takerQuote
  };
};

onMounted(() => {
  initWorker();
  initChart();
  fetchTickerList();
  reloadChart();
});
onUnmounted(() => {
  if (peakWorker) peakWorker.terminate();
  if (streamSocket) streamSocket.close();
  if (apiSocket) apiSocket.close();
  if (chart) chart.remove();
  window.removeEventListener('resize', handleResize);
});
</script>

<style scoped>
.app-layout { display: flex; height: 100vh; background: #131722; color: #d1d4dc; font-family: -apple-system, sans-serif; overflow: hidden; }
.sidebar { width: 320px; display: flex; flex-direction: column; border-right: 1px solid #2a2e39; background: #171b26; }
.sidebar-header { padding: 10px; }
.market-toggle { display: flex; background: #2a2e39; border-radius: 4px; margin-bottom: 8px; padding: 2px; }
.market-toggle button { flex: 1; background: transparent; border: none; color: #848e9c; padding: 6px; cursor: pointer; border-radius: 4px; }
.market-toggle button.active { background: #474d57; color: #fff; font-weight: bold; }
.search-input { width: 100%; background: #2a2e39; border: 1px solid #474d57; color: #fff; padding: 6px 10px; border-radius: 4px; outline: none; box-sizing: border-box; }
.list-header { display: flex; padding: 8px 10px; font-size: 12px; color: #848e9c; border-bottom: 1px solid #2a2e39; cursor: pointer; }
.coin-list { flex: 1; overflow-y: auto; }
.coin-list::-webkit-scrollbar { width: 6px; }
.coin-list::-webkit-scrollbar-thumb { background: #2a2e39; border-radius: 3px; }
.coin-item { display: flex; padding: 10px; cursor: pointer; border-bottom: 1px solid #1e232d; font-size: 13px; }
.coin-item:hover { background: #1e232d; }
.coin-item.active { background: #2a2e39; }
.col-name { flex: 1.2; display: flex; align-items: center; }
.col-price { flex: 1; text-align: right; }
.col-change { flex: 1; text-align: right; }
.col-vol { flex: 1.2; text-align: right; color: #848e9c; }
.base-asset { color: #fff; font-weight: bold; }
.quote-asset { color: #848e9c; font-size: 11px; }
.sort-icon { font-size: 10px; margin-left: 2px; }
.main-content { flex: 1; display: flex; flex-direction: column; position: relative; }
.toolbar { height: 48px; display: flex; justify-content: space-between; align-items: center; padding: 0 16px; border-bottom: 1px solid #2a2e39; background: #131722; }
.symbol-title { font-size: 18px; font-weight: bold; margin-right: 20px; color: #fff; }
.period-group { display: flex; align-items: center; }
.period-group button { background: transparent; border: none; color: #848e9c; margin-right: 5px; cursor: pointer; padding: 4px 8px; border-radius: 4px; }
.period-group button:hover { color: #fff; }
.period-group button.active { color: #F0B90B; background: #2a2e39; }
.custom-period-select { position: relative; margin-left: 5px; display: flex; align-items: center; }
.custom-period-select select { appearance: none; background: #2a2e39; color: #848e9c; border: 1px solid #474d57; border-radius: 4px; padding: 3px 20px 3px 8px; cursor: pointer; font-size: 12px; outline: none; }
.custom-period-select select:hover { color: #fff; border-color: #848e9c; }
.custom-period-select::after { content: '▼'; position: absolute; right: 6px; font-size: 8px; color: #848e9c; pointer-events: none; }
.current-custom-label { margin-left: 8px; color: #F0B90B; font-size: 12px; font-weight: bold; }
.chart-wrapper { flex: 1; position: relative; }
.chart-container { width: 100%; height: 100%; }
.floating-legend { position: absolute; left: 12px; top: 12px; z-index: 2; font-size: 12px; font-family: monospace; pointer-events: none; }
.legend-row { display: flex; gap: 12px; margin-bottom: 4px; }
.sub-legends { gap: 15px; color: #848e9c; } 
.l-label { color: #848e9c; margin-right: 2px; }
.l-val { font-weight: bold; }
.text-up { color: #0ECB81; }
.text-down { color: #F6465D; }
.status-live { color: #0ECB81; }
.status-offline { color: #848e9c; }
.loading-text { text-align: center; padding: 20px; color: #848e9c; }
.left-group, .right-group { display: flex; align-items: center; gap: 10px; }
.indicator-group { display: flex; gap: 10px; border-left: 1px solid #2a2e39; padding-left: 10px; }
.control-item { display: flex; align-items: center; }
.checkbox-label { font-size: 13px; display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; color: #b2b5be; }
.checkbox-label:hover { color: #fff; }
.small-input { width: 40px; background: #2a2e39; border: 1px solid #474d57; color: #fff; border-radius: 4px; padding: 2px 5px; outline: none; text-align: center;}
.status { font-size: 12px; }
.status-loading { color: #F0B90B; }
.status-calculating { color: #2196F3; animation: pulse 1s infinite; }
.divider { width: 1px; height: 20px; background: #2a2e39; margin: 0 5px; }
.input-label { font-size: 12px; color: #848e9c; margin-right: 2px; }
.param-box { display: flex; align-items: center; }
.mode-select { background: #2a2e39; color: #d1d4dc; border: 1px solid #474d57; border-radius: 4px; padding: 2px 5px; font-size: 12px; outline: none; cursor: pointer; height: 22px; }
.mode-select:hover { border-color: #848e9c; }

@keyframes pulse {
  0% { opacity: 0.6; }
  50% { opacity: 1; }
  100% { opacity: 0.6; }
}
</style>