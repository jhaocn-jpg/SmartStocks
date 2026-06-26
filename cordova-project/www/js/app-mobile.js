/**
 * 尾盘选股工具 - 移动版 (完全前端化)
 * 直接请求东方财富 API，无需后端服务器
 */

// 全局状态
const AppState = {
    allStocks: {},
    indices: {},
    screenedResults: [],
    isLoading: false,
    apiBase: 'http://push2.eastmoney.com'  // 东方财富 API
};

// ==================== 初始化 ====================

document.addEventListener('deviceready', function() {
    console.log('Device is ready');
    initApp();
}, false);

document.addEventListener('DOMContentLoaded', function() {
    // 如果是浏览器调试环境（非 Cordova），也初始化
    if (!window.cordova) {
        console.log('Running in browser mode');
        initApp();
    }
}, false);

function initApp() {
    console.log('Initializing app...');
    
    // 绑定按钮事件
    document.getElementById('btn-refresh').addEventListener('click', refreshData);
    document.getElementById('btn-screen').addEventListener('click', startScreening);
    document.getElementById('btn-start-screening').addEventListener('click', startScreening);
    document.getElementById('btn-history').addEventListener('click', showHistory);
    
    // 加载初始数据
    refreshData();
}

// ==================== API 请求 ====================

/**
 * 使用 Cordova advanced-http 或普通 fetch/XHR 请求 API
 */
async function requestAPI(url, params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const fullURL = `${url}?${queryString}`;
    
    // 方式1: Cordova advanced-http 插件（推荐，无 CORS 问题）
    if (window.cordova && window.cordova.plugin && window.cordova.plugin.http) {
        console.log('Using Cordova advanced-http plugin');
        try {
            const response = await new Promise((resolve, reject) => {
                window.cordova.plugin.http.get(
                    url,
                    params,
                    { 'Content-Type': 'application/json' },
                    resolve,
                    reject
                );
            });
            return JSON.parse(response.data);
        } catch (err) {
            throw err;  // re-throw with original error structure
        }
    }
    
    // 方式2: 原生 XMLHttpRequest（绕过部分 CORS 限制）
    if (window.cordova) {
        console.log('Using XHR for Cordova');
        return new Promise((resolve, reject) => {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', fullURL, true);
            xhr.onload = function() {
                if (xhr.status === 200) {
                    try { resolve(JSON.parse(xhr.responseText)); }
                    catch(e) { reject(e); }
                } else {
                    reject(new Error('HTTP ' + xhr.status));
                }
            };
            xhr.onerror = function() { reject(new Error('Network error')); };
            xhr.send();
        });
    }

    // 方式3: 浏览器 fetch（调试用，可能有 CORS 问题）
    console.log('Using fetch API (browser mode)');
    const res = await fetch(fullURL, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36'
        },
        mode: 'cors'
    });
    return await res.json();
}

/**
 * 获取市场指数数据
 */
async function fetchIndices() {
    const secids = '1.000001,0.399001,0.399006';  // 上证、深证、创业板
    const fields = 'f2,f3,f4,f12,f14';  // 最新价、涨跌幅、涨跌额、代码、名称
    
    try {
        const data = await requestAPI(`${AppState.apiBase}/api/qt/ulist.np/get`, {
            fltt: 2,
            secids: secids,
            fields: fields
        });
        
        if (data && data.data && data.data.diff) {
            return data.data.diff;
        }
        return [];
    } catch (error) {
        console.error('Failed to fetch indices:', error);
        throw error;
    }
}

/**
 * 获取股票列表 (涨跌幅排行)
 */
async function fetchStockList() {
    // 获取沪深 A 股列表，按涨跌幅排序
    const fields = 'f12,f14,f2,f3,f62,f184,f66,f69,f72,f75,f78,f81,f84,f87,f90,f93,f96,f99,f102,f105,f108,f111,f114,f117,f120,f123,f126,f129,f132,f135,f138,f141,f144,f147,f150,f153,f156,f159,f162';
    
    try {
        const data = await requestAPI(`${AppState.apiBase}/api/qt/clist/get`, {
            pn: 1,
            pz: 5000,  // 每页数量
            po: 1,
            np: 1,
            fltt: 2,
            invt: 2,
            fid: 'f3',  // 按涨跌幅排序
            fs: 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23',  // 沪深 A 股
            fields: fields
        });
        
        if (data && data.data && data.data.diff) {
            return data.data.diff;
        }
        return [];
    } catch (error) {
        console.error('Failed to fetch stock list:', error);
        throw error;
    }
}

// ==================== 数据处理 ====================

/**
 * 解析股票数据
 */
function parseStockData(rawData) {
    const stocks = {};
    
    rawData.forEach(item => {
        const stock = {
            code: item.f12,
            name: item.f14,
            price: item.f2,
            changePct: item.f3,
            // 主动买入额相关字段 (需要从其他 API 获取或估算)
            activeBuyAmount: 0,
            amount: 0,
            circulatingMarketCap: 0,
            buyCapRatio: 0
        };
        
        // 如果 API 返回了相关数据，使用它
        // f62: 主力净流入额
        // 这里需要根据东方财富 API 的实际字段调整
        
        stocks[stock.code] = stock;
    });
    
    return stocks;
}

/**
 * 计算买入/市值比
 */
function calculateBuyCapRatio(stock) {
    if (stock.circulatingMarketCap > 0) {
        stock.buyCapRatio = (stock.activeBuyAmount / stock.circulatingMarketCap) * 100;
    }
    return stock;
}

// ==================== 选股逻辑 ====================

/**
 * 筛选股票
 */
function screenStocks(stocks, criteria) {
    const results = [];
    
    Object.values(stocks).forEach(stock => {
        // 涨跌幅过滤
        if (stock.changePct < criteria.changeMin || stock.changePct > criteria.changeMax) {
            return;
        }
        
        // 成交额过滤
        if (stock.amount < criteria.amountMin || stock.amount > criteria.amountMax) {
            return;
        }
        
        // 买入/市值比过滤
        if (stock.buyCapRatio < criteria.buyCapRatio) {
            return;
        }
        
        results.push(stock);
    });
    
    // 按买入/市值比排序
    results.sort((a, b) => b.buyCapRatio - a.buyCapRatio);
    
    return results;
}

// ==================== UI 更新 ====================

/**
 * 更新市场指数显示
 */
function updateIndicesUI(indices) {
    indices.forEach(index => {
        let elementId = '';
        if (index.f12 === '000001') elementId = 'index-sh';
        else if (index.f12 === '399001') elementId = 'index-sz';
        else if (index.f12 === '399006') elementId = 'index-cy';
        
        if (elementId) {
            const card = document.getElementById(elementId);
            if (card) {
                const valueEl = card.querySelector('.index-value');
                const changeEl = card.querySelector('.index-change');
                
                valueEl.textContent = index.f2.toFixed(2);
                changeEl.textContent = `${index.f3 > 0 ? '+' : ''}${index.f3.toFixed(2)}%`;
                changeEl.className = `index-change ${index.f3 >= 0 ? 'rise' : 'fall'}`;
            }
        }
    });
}

/**
 * 更新选股结果表格
 */
function updateResultsUI(results) {
    const tbody = document.getElementById('results-body');
    const countEl = document.getElementById('results-count');
    const section = document.getElementById('results-section');
    
    tbody.innerHTML = '';
    countEl.textContent = results.length;
    
    if (results.length === 0) {
        section.style.display = 'none';
        showToast('未找到符合条件的股票', 'warning');
        return;
    }
    
    section.style.display = 'block';
    
    results.forEach(stock => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${stock.code}</td>
            <td>${stock.name}</td>
            <td class="${stock.changePct >= 0 ? 'rise' : 'fall'}">${stock.price.toFixed(2)}</td>
            <td class="${stock.changePct >= 0 ? 'rise' : 'fall'}">${stock.changePct > 0 ? '+' : ''}${stock.changePct.toFixed(2)}%</td>
            <td>${stock.buyCapRatio.toFixed(2)}%</td>
            <td><button class="btn btn-sm" onclick="showStockDetail('${stock.code}')">详情</button></td>
        `;
        tbody.appendChild(tr);
    });
}

/**
 * 显示加载状态
 */
function showLoading(show) {
    const overlay = document.getElementById('loading-overlay');
    AppState.isLoading = show;
    overlay.style.display = show ? 'flex' : 'none';
}

/**
 * 显示 Toast 提示
 */
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

// ==================== 主流程 ====================

/**
 * 刷新数据
 */
async function refreshData() {
    if (AppState.isLoading) return;
    
    showLoading(true);
    showToast('正在获取数据...', 'info');
    
    try {
        // 获取指数数据
        const indices = await fetchIndices();
        AppState.indices = indices;
        updateIndicesUI(indices);
        
        // 获取股票列表
        const stockList = await fetchStockList();
        AppState.allStocks = parseStockData(stockList);
        
        showToast('数据刷新成功', 'success');
    } catch (error) {
        console.error('Refresh failed:', error);
        showToast('数据获取失败: ' + error.message, 'error');
        
        // 使用模拟数据 (调试用)
        if (!window.cordova) {
            loadMockData();
        }
    } finally {
        showLoading(false);
    }
}

/**
 * 开始选股
 */
async function startScreening() {
    if (Object.keys(AppState.allStocks).length === 0) {
        showToast('请先刷新数据', 'warning');
        return;
    }
    
    const criteria = {
        changeMin: parseFloat(document.getElementById('input-change-min').value),
        changeMax: parseFloat(document.getElementById('input-change-max').value),
        amountMin: parseFloat(document.getElementById('input-amount-min').value) * 10000,  // 转成元
        amountMax: parseFloat(document.getElementById('input-amount-max').value) * 10000,
        buyCapRatio: parseFloat(document.getElementById('input-buy-cap-ratio').value)
    };
    
    showLoading(true);
    
    try {
        const results = screenStocks(AppState.allStocks, criteria);
        AppState.screenedResults = results;
        updateResultsUI(results);
        
        showToast(`找到 ${results.length} 只符合条件的股票`, 'success');
    } catch (error) {
        console.error('Screening failed:', error);
        showToast('选股失败: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

/**
 * 显示股票详情
 */
function showStockDetail(code) {
    const stock = AppState.allStocks[code];
    if (!stock) return;
    
    alert(`股票代码: ${stock.code}\n名称: ${stock.name}\n现价: ${stock.price}\n涨跌幅: ${stock.changePct}%`);
    // 这里可以打开详情页面
}

/**
 * 显示历史复盘
 */
function showHistory() {
    alert('历史复盘功能开发中...');
    // TODO: 实现历史复盘功能
}

// ==================== 调试用模拟数据 ====================

function loadMockData() {
    console.log('Loading mock data for debugging');
    
    // 模拟指数数据
    AppState.indices = [
        { f12: '000001', f14: '上证指数', f2: 3200.50, f3: 0.85 },
        { f12: '399001', f14: '深证成指', f2: 10500.30, f3: 1.20 },
        { f12: '399006', f14: '创业板指', f2: 2100.80, f3: -0.50 }
    ];
    updateIndicesUI(AppState.indices);
    
    // 模拟股票数据
    AppState.allStocks = {
        '600519': { code: '600519', name: '贵州茅台', price: 1800.50, changePct: 1.2, activeBuyAmount: 500000000, amount: 1000000000, circulatingMarketCap: 200000000000, buyCapRatio: 0.25 },
        '000001': { code: '000001', name: '平安银行', price: 12.50, changePct: -0.8, activeBuyAmount: 100000000, amount: 500000000, circulatingMarketCap: 50000000000, buyCapRatio: 0.20 },
        '300750': { code: '300750', name: '宁德时代', price: 200.30, changePct: 2.5, activeBuyAmount: 800000000, amount: 1500000000, circulatingMarketCap: 300000000000, buyCapRatio: 0.27 }
    };
    
    showToast('已加载模拟数据 (调试模式)', 'warning');
}
