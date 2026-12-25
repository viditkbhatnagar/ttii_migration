// The lesson quiz page the mobile app opens in its web view (see
// content/app-quiz-link.ts for why). Static HTML: no server data is
// interpolated — the page reads its signed token from its own URL and talks to
// /api/app/quiz/:id/{data,start,submit}. Self-contained (inline CSS/JS, system
// fonts) so it loads fast inside the app on a slow connection.

export function renderAppQuizPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Assessment</title>
<style>
  :root { --orange:#f26b0f; --orange-dark:#d85b05; --blue:#1d5fd8; --ink:#1f2633; --muted:#6b7280;
          --line:#e7e9ee; --bg:#f6f7fb; --ok:#16a34a; --ok-bg:#eaf8ef; --bad:#dc2626; --bad-bg:#fdecec; }
  * { box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  html,body { margin:0; padding:0; background:var(--bg); color:var(--ink);
    font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif; }
  .wrap { max-width:640px; margin:0 auto; padding:16px 16px 120px; }
  .hero { background:linear-gradient(120deg,var(--blue),#3b7bf0 55%,var(--orange)); color:#fff;
    border-radius:18px; padding:18px 18px 16px; margin-bottom:16px; }
  .hero small { opacity:.85; font-size:13px; letter-spacing:.02em; text-transform:uppercase; }
  .hero h1 { font-size:20px; margin:4px 0 0; line-height:1.3; }
  .bar { height:6px; background:rgba(255,255,255,.35); border-radius:6px; margin-top:14px; overflow:hidden; }
  .bar > i { display:block; height:100%; width:0; background:#fff; border-radius:6px; transition:width .25s; }
  .card { background:#fff; border:1px solid var(--line); border-radius:16px; padding:18px; margin-bottom:14px; }
  .qno { color:var(--muted); font-size:13px; font-weight:600; margin-bottom:6px; }
  .qtext { font-size:17px; font-weight:600; white-space:pre-wrap; margin:0 0 14px; }
  .hint { color:var(--muted); font-size:13px; margin:-8px 0 12px; }
  .opt { display:flex; align-items:flex-start; gap:12px; width:100%; text-align:left; background:#fff;
    border:1.5px solid var(--line); border-radius:12px; padding:13px 14px; margin:0 0 10px; font:inherit;
    color:inherit; cursor:pointer; }
  .opt .mark { flex:0 0 24px; height:24px; border-radius:50%; border:2px solid #c5cad3; display:flex;
    align-items:center; justify-content:center; font-size:13px; font-weight:700; color:var(--muted); }
  .opt.multi .mark { border-radius:6px; }
  .opt.sel { border-color:var(--orange); background:#fff6ef; }
  .opt.sel .mark { border-color:var(--orange); background:var(--orange); color:#fff; }
  .nav { position:fixed; left:0; right:0; bottom:0; background:#fff; border-top:1px solid var(--line);
    padding:12px 16px calc(12px + env(safe-area-inset-bottom)); }
  .nav .in { max-width:640px; margin:0 auto; display:flex; gap:10px; }
  button.btn { flex:1; border:0; border-radius:12px; padding:14px; font:inherit; font-weight:700; cursor:pointer; }
  .btn.primary { background:var(--orange); color:#fff; }
  .btn.primary:active { background:var(--orange-dark); }
  .btn.ghost { background:#eef1f6; color:var(--ink); }
  .btn[disabled] { opacity:.5; }
  .center { text-align:center; }
  .muted { color:var(--muted); }
  .score { font-size:48px; font-weight:800; margin:6px 0 2px; color:var(--blue); }
  .pills { display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin:12px 0 4px; }
  .pill { border-radius:999px; padding:6px 12px; font-size:14px; font-weight:600; background:#eef1f6; }
  .pill.ok { background:var(--ok-bg); color:var(--ok); } .pill.bad { background:var(--bad-bg); color:var(--bad); }
  .rev { border-left:4px solid var(--line); padding:12px 14px; margin-bottom:10px; background:#fff; border-radius:12px; }
  .rev.ok { border-left-color:var(--ok); } .rev.bad { border-left-color:var(--bad); }
  .rev p { margin:4px 0; font-size:14px; }
  .rev .q { font-weight:600; font-size:15px; }
  .warn { background:#fff6ef; border:1px solid #fbd2b0; color:#9a4a0b; border-radius:12px; padding:12px 14px;
    margin-bottom:14px; font-size:14px; }
  .spin { width:34px; height:34px; border:3px solid #dfe3ea; border-top-color:var(--orange); border-radius:50%;
    margin:40px auto 14px; animation:sp 0.8s linear infinite; }
  @keyframes sp { to { transform:rotate(360deg); } }
  .hidden { display:none !important; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero"><small>Assessment</small><h1 id="title">Loading…</h1><div class="bar"><i id="bar"></i></div></div>
  <div id="view"><div class="spin"></div><p class="center muted">Loading questions…</p></div>
</div>
<div class="nav hidden" id="nav"><div class="in">
  <button class="btn ghost" id="prev" type="button">Previous</button>
  <button class="btn primary" id="next" type="button">Next</button>
</div></div>
<script>
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var token = params.get('t') || '';
  var m = location.pathname.match(/\\/app\\/quiz\\/(\\d+)/);
  var fileId = m ? m[1] : '';
  var base = location.pathname.replace(/\\/+$/, '');
  var quiz = null, attemptId = null, index = 0, answers = {}, confirmSkip = false, busy = false;
  var view = document.getElementById('view'), nav = document.getElementById('nav');
  var prevBtn = document.getElementById('prev'), nextBtn = document.getElementById('next');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function letter(i) { return String.fromCharCode(65 + i); }
  // Lesson summaries are rich text ("<ul><li>…"). Turn them into plain lines
  // with bullets. DOMParser documents are inert: no scripts run, no images load.
  function plainText(html) {
    var marked = String(html == null ? '' : html)
      .replace(/<li[^>]*>/gi, '\\n\\u2022 ')
      .replace(/<br\\s*\\/?>/gi, '\\n')
      .replace(/<\\/(p|div|li|ul|ol|h[1-6])>/gi, '\\n');
    var text;
    try { text = new DOMParser().parseFromString(marked, 'text/html').body.textContent || ''; }
    catch (e) { text = marked.replace(/<[^>]+>/g, ' '); }
    return text.replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{2,}/g, '\\n').trim();
  }
  function setBar(fraction) { document.getElementById('bar').style.width = Math.round(fraction * 100) + '%'; }
  function api(path, body) {
    var url = base + path + '?t=' + encodeURIComponent(token);
    var opts = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
                    : { method: 'GET' };
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return { status: 0, message: 'Unexpected response (' + r.status + ')' }; });
    });
  }
  function message(title, text, retry) {
    nav.classList.add('hidden');
    view.innerHTML = '<div class="card center"><h2 style="margin:6px 0 8px;font-size:19px">' + esc(title) +
      '</h2><p class="muted" style="margin:0 0 6px">' + esc(text) + '</p>' +
      (retry ? '<button class="btn primary" id="retry" type="button" style="margin-top:12px;width:100%">Try again</button>' : '') +
      '</div>';
    if (retry) document.getElementById('retry').onclick = retry;
  }
  function closeInApp() {
    try { if (window.test && window.test.postMessage) { window.test.postMessage('close'); } } catch (e) {}
  }
  function isSelected(q, i) {
    var a = answers[q.id];
    return Array.isArray(a) ? a.indexOf(i) !== -1 : a === i;
  }
  function choose(q, i) {
    if (q.question_type === 1) {
      var list = Array.isArray(answers[q.id]) ? answers[q.id].slice() : [];
      var at = list.indexOf(i);
      if (at === -1) list.push(i); else list.splice(at, 1);
      if (list.length) answers[q.id] = list.sort(); else delete answers[q.id];
    } else {
      answers[q.id] = i;
    }
    confirmSkip = false;
    renderQuestion();
  }
  function unansweredCount() {
    return quiz.questions.filter(function (q) {
      var a = answers[q.id]; return a === undefined || (Array.isArray(a) && !a.length);
    }).length;
  }

  function renderIntro() {
    nav.classList.add('hidden');
    setBar(0);
    var last = quiz.last_attempt;
    var html = '<div class="card">';
    var about = plainText(quiz.description);
    if (about) html += '<p class="muted" style="margin-top:0;white-space:pre-line">' + esc(about) + '</p>';
    html += '<p style="margin:0 0 4px"><b>' + quiz.total_questions + '</b> question' + (quiz.total_questions === 1 ? '' : 's') +
      '. Pick the best answer for each one. You can move back and forth before you submit.</p>';
    if (last && last.graded) {
      html += '<div class="warn" style="margin:14px 0 0">Your last score: <b>' + esc(last.percentage) + '%</b> (' +
        esc(last.correct) + ' of ' + esc(last.total_questions) + ' correct). You can take it again.</div>';
    }
    html += '<button class="btn primary" id="start" type="button" style="width:100%;margin-top:16px">' +
      (last ? 'Take it again' : 'Start') + '</button></div>';
    view.innerHTML = html;
    document.getElementById('start').onclick = start;
  }

  function start() {
    if (busy) return; busy = true;
    view.innerHTML = '<div class="spin"></div>';
    api('/start', {}).then(function (res) {
      busy = false;
      if (res.status !== 1 || !res.data) { message('Could not start', res.message || 'Please try again.', start); return; }
      attemptId = res.data.attempt_id; index = 0; answers = {}; confirmSkip = false;
      renderQuestion();
    }).catch(function () { busy = false; message('No connection', 'Check your internet connection and try again.', start); });
  }

  function renderQuestion() {
    var q = quiz.questions[index];
    var total = quiz.questions.length;
    setBar((index + 1) / total);
    var multi = q.question_type === 1;
    var html = '<div class="card"><div class="qno">Question ' + (index + 1) + ' of ' + total + '</div>' +
      '<p class="qtext">' + esc(q.question) + '</p>' + (multi ? '<p class="hint">Select all that apply.</p>' : '');
    q.options.forEach(function (opt, i) {
      html += '<button type="button" class="opt' + (multi ? ' multi' : '') + (isSelected(q, i) ? ' sel' : '') +
        '" data-i="' + i + '"><span class="mark">' + (multi ? (isSelected(q, i) ? '&#10003;' : '') : letter(i)) +
        '</span><span>' + esc(opt) + '</span></button>';
    });
    html += '</div>';
    var last = index === total - 1;
    if (last && confirmSkip) {
      var left = unansweredCount();
      html = '<div class="warn">You have not answered ' + left + ' question' + (left === 1 ? '' : 's') +
        '. Tap <b>Submit anyway</b> to finish, or go back to answer ' + (left === 1 ? 'it' : 'them') + '.</div>' + html;
    }
    view.innerHTML = html;
    Array.prototype.forEach.call(view.querySelectorAll('.opt'), function (el) {
      el.onclick = function () { choose(q, Number(el.getAttribute('data-i'))); };
    });
    nav.classList.remove('hidden');
    prevBtn.disabled = index === 0;
    nextBtn.textContent = last ? (confirmSkip ? 'Submit anyway' : 'Submit') : 'Next';
    window.scrollTo(0, 0);
  }

  prevBtn.onclick = function () { if (index > 0) { index -= 1; confirmSkip = false; renderQuestion(); } };
  nextBtn.onclick = function () {
    if (!quiz) return;
    if (index < quiz.questions.length - 1) { index += 1; renderQuestion(); return; }
    if (unansweredCount() > 0 && !confirmSkip) { confirmSkip = true; renderQuestion(); return; }
    submit();
  };

  function submit() {
    if (busy) return; busy = true;
    nextBtn.disabled = true;
    var payload = {
      attempt_id: attemptId,
      answers: quiz.questions.map(function (q) {
        var a = answers[q.id];
        return { question_id: q.id, selected: a === undefined ? null : a };
      })
    };
    api('/submit', payload).then(function (res) {
      busy = false; nextBtn.disabled = false;
      if (res.status !== 1 || !res.data) { message('Could not submit', res.message || 'Please try again.', submit); return; }
      renderResult(res.data);
    }).catch(function () {
      busy = false; nextBtn.disabled = false;
      message('No connection', 'Your answers are kept. Check your internet connection and try again.', submit);
    });
  }

  function optionText(q, idx) {
    var list = Array.isArray(idx) ? idx : (idx === null || idx === undefined ? [] : [idx]);
    if (!list.length) return 'Not answered';
    return list.map(function (i) { return letter(i) + '. ' + (q.options[i] != null ? q.options[i] : ''); }).join(', ');
  }

  function renderResult(r) {
    nav.classList.add('hidden');
    setBar(1);
    var byId = {};
    quiz.questions.forEach(function (q) { byId[q.id] = q; });
    var html = '<div class="card center"><div class="muted">Your score</div><div class="score">' + esc(r.percentage) + '%</div>' +
      '<div class="muted">' + esc(r.correct) + ' of ' + esc(r.gradable || r.total_questions) + ' correct</div>' +
      '<div class="pills"><span class="pill ok">Correct ' + esc(r.correct) + '</span><span class="pill bad">Wrong ' +
      esc(r.incorrect) + '</span><span class="pill">Skipped ' + esc(r.skip) + '</span></div></div>';
    if (Array.isArray(r.review) && r.review.length) {
      html += '<h3 style="font-size:16px;margin:18px 4px 10px">Review your answers</h3>';
      r.review.forEach(function (row, n) {
        var q = byId[row.question_id]; if (!q) return;
        var cls = row.isCorrect === true ? 'ok' : (row.isCorrect === false ? 'bad' : '');
        html += '<div class="rev ' + cls + '"><p class="q">' + (n + 1) + '. ' + esc(q.question) + '</p>' +
          '<p>Your answer: <b>' + esc(optionText(q, row.selected)) + '</b></p>' +
          (row.isCorrect === true ? '' : '<p>Correct answer: <b>' + esc(optionText(q, row.correct)) + '</b></p>') + '</div>';
      });
    }
    html += '<button class="btn ghost" id="again" type="button" style="width:100%;margin-top:8px">Take it again</button>' +
      '<button class="btn primary" id="done" type="button" style="width:100%;margin-top:10px">Done</button>' +
      '<p class="center muted hidden" id="doneNote" style="font-size:14px">All set — use the back arrow at the top to return to your lesson.</p>';
    view.innerHTML = html;
    window.scrollTo(0, 0);
    document.getElementById('again').onclick = start;
    document.getElementById('done').onclick = function () {
      closeInApp();
      document.getElementById('doneNote').classList.remove('hidden');
    };
  }

  function load() {
    if (!token || !fileId) { message('Link not valid', 'Go back and open the assessment again.'); return; }
    api('/data').then(function (res) {
      if (res.status !== 1 || !res.data) {
        var expired = res.reason === 'expired';
        message(expired ? 'Link expired' : 'Could not open this assessment',
          expired ? 'Go back and open the assessment again.' : (res.message || 'Please try again.'), expired ? null : load);
        return;
      }
      quiz = res.data;
      document.title = quiz.title || 'Assessment';
      document.getElementById('title').textContent = quiz.title || 'Assessment';
      if (!quiz.questions || !quiz.questions.length) {
        message('No questions yet', 'This assessment does not have any questions yet. Please check back later.');
        return;
      }
      renderIntro();
    }).catch(function () { message('No connection', 'Check your internet connection and try again.', load); });
  }
  load();
})();
</script>
</body>
</html>`;
}
