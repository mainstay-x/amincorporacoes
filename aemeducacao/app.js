const PLATFORM_ID = "aem-educacao";
const PLATFORM_COURSE_IDS = ["metodo-tdoc"];
const CONTACT_URL = "https://wa.me/5524999878760";
const DEFAULT_COVER = "../assets/acompanhamento-casa.jpg";
const LOGIN_REDIRECT_URL = "https://amincorporacoes.mainstay-x.com.br/aemeducacao/";
const FREE_COURSES = [
  {
    id: "aulas-abertas",
    titulo: "Aulas abertas",
    capa: DEFAULT_COVER,
    descricao: "Aulas gratuitas da A&M Educação, liberadas para todos os alunos.",
    liberado_em: "",
    validade_ate: "",
    gratuito: true,
    materiais: [
      {
        id: "aula-vendas-corretoras",
        tipo: "video",
        formato: "video",
        titulo: "Preparando corretoras para o lançamento",
        descricao: "Aula de vendas com Gerson Marçola para corretoras.",
        duracao: "Aula gratuita",
        url: "https://player-vz-b9ef5310-065.tv.pandavideo.com.br/embed/?v=bfd4460d-f382-4adb-87dd-6b4c7d7f7d4c"
      }
    ]
  }
];

const app = document.querySelector("#app");
const sidebar = document.querySelector(".sidebar");
const logoutButton = document.querySelector("#logoutButton");
const client = window.supabase?.createClient(FLOWCORE_SUPABASE_URL, FLOWCORE_SUPABASE_ANON_KEY, {
  auth: { storageKey: "aem-educacao-student-session", storage: window.sessionStorage }
});
const materialCompletionPrefix = "aem-educacao-material-completion";
let pendingOtpEmail = "";
let notificationsTimer = null;

let state = emptyState();

function emptyState() {
  return {
    isAuthenticated: false,
    aluno: null,
    cursos: [],
    notifications: [],
    notificationSelectedId: null,
    notificationShowDeleted: false,
    avatarUid: "",
    avatarUrl: ""
  };
}

const materialLabels = {
  documento: "Documentos",
  video: "Aulas",
  simulador: "Ferramentas",
  certificado: "Certificados"
};

async function boot() {
  if (!client) {
    renderLogin("Não foi possível carregar a plataforma. Recarregue a página.", true);
    return;
  }

  const { data } = await client.auth.getSession();
  if (data.session) {
    app.innerHTML = `<section class="page-loading" aria-busy="true"><div class="loading-bar"></div><p>Carregando seu painel…</p></section>`;
    await openStudentSession();
  } else {
    renderLogin();
  }

  window.addEventListener("hashchange", renderRoute);
  logoutButton.addEventListener("click", async () => {
    await client.auth.signOut();
    clearInterval(notificationsTimer);
    notificationsTimer = null;
    state = emptyState();
    window.location.hash = "";
    renderLogin();
  });
}

function renderLogin(message = "", isError = false) {
  sidebar.classList.add("is-hidden");
  const template = document.querySelector("#loginTemplate");
  app.replaceChildren(template.content.cloneNode(true));
  setLoginStatus(message, isError);
  document.querySelector("#loginForm").addEventListener("submit", requestLoginCode);
  document.querySelector("#otpForm").addEventListener("submit", verifyLoginCode);
  bindOtpInputs();
  document.querySelector("#changeEmailButton").addEventListener("click", () => {
    otpRequestId += 1;
    pendingOtpEmail = "";
    renderLogin();
  });
}

let otpRequestId = 0;

async function requestLoginCode(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  const email = String(data.email || "").trim().toLowerCase();
  const requestId = ++otpRequestId;
  const waitNote = "O e-mail pode levar até 1 minuto para chegar. Confira também a caixa de spam.";

  pendingOtpEmail = email;
  showOtpStep(true);
  setLoginStatus(`Enviando o código para ${email}. ${waitNote}`);

  let error = null;
  try {
    ({ error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: LOGIN_REDIRECT_URL } }));
  } catch (caught) {
    error = caught;
  }
  if (requestId !== otpRequestId || pendingOtpEmail !== email) return;

  if (error) {
    pendingOtpEmail = "";
    showOtpStep(false);
    setLoginStatus(getAuthErrorMessage(error, "Não foi possível enviar o código."), true);
    return;
  }
  setLoginStatus(`Código enviado para ${email}. ${waitNote}`);
}

function showOtpStep(visible) {
  const loginForm = document.querySelector("#loginForm");
  const otpForm = document.querySelector("#otpForm");
  if (!loginForm || !otpForm) return;
  loginForm.style.display = visible ? "none" : "grid";
  otpForm.style.display = visible ? "grid" : "none";
  if (visible) document.querySelector(".otp-box")?.focus();
}

function bindOtpInputs() {
  const boxes = [...document.querySelectorAll(".otp-box")];
  const hidden = document.querySelector("#otpToken");
  if (!hidden) return;
  const syncToken = () => { hidden.value = boxes.map(input => input.value).join(""); };

  boxes.forEach((input, index) => {
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\D/g, "").slice(-1);
      syncToken();
      if (input.value && boxes[index + 1]) boxes[index + 1].focus();
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Backspace" && !input.value && boxes[index - 1]) boxes[index - 1].focus();
    });
    input.addEventListener("paste", event => {
      event.preventDefault();
      const pasted = (event.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      pasted.split("").forEach((digit, digitIndex) => {
        if (boxes[digitIndex]) boxes[digitIndex].value = digit;
      });
      syncToken();
      boxes[Math.min(pasted.length, boxes.length) - 1]?.focus();
    });
  });
}

async function verifyLoginCode(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  const token = String(data.token || "").replace(/\D/g, "");

  if (!pendingOtpEmail) {
    setLoginStatus("Informe o e-mail novamente para receber um novo código.", true);
    return;
  }
  if (token.length !== 6) {
    setLoginStatus("Digite o código de 6 dígitos.", true);
    return;
  }

  setLoginStatus("Validando código...");
  try {
    const { error } = await client.auth.verifyOtp({ email: pendingOtpEmail, token, type: "email" });
    if (error) {
      setLoginStatus(getAuthErrorMessage(error, "Código inválido ou expirado."), true);
      return;
    }
  } catch (error) {
    setLoginStatus(getAuthErrorMessage(error, "Erro de comunicação ao validar o código."), true);
    return;
  }

  await openStudentSession();
}

async function openStudentSession() {
  try {
    await loadStudentState();
    state.isAuthenticated = true;
    sidebar.classList.remove("is-hidden");
    window.location.hash = "#dashboard";
    renderRoute();

    Promise.all([
      loadAvatar().catch(() => {}),
      loadNotifications().catch(() => {})
    ]).then(() => {
      iniciarNotificacoes();
      atualizarBadgeNotificacoes();
      const view = (window.location.hash.replace("#", "") || "dashboard").split("/")[0];
      if (view === "dashboard" || view === "perfil") renderRoute();
    });
  } catch (error) {
    await client.auth.signOut();
    state = emptyState();
    renderLogin(error.message || "Não foi possível carregar sua área do aluno.", true);
  }
}

async function loadStudentState() {
  const { data: sessionData } = await client.auth.getSession();
  const usuario = sessionData?.session?.user;
  if (!usuario) throw new Error("Sessão expirada. Entre novamente.");

  const [studentResult, accessResult, coursesResult, materialsResult] = await Promise.all([
    client.from("students")
      .select("id,name,email,auth_user_id")
      .eq("auth_user_id", usuario.id)
      .maybeSingle(),
    client.from("course_access")
      .select("course_id,valid_until,granted_at,source,students!inner(auth_user_id)")
      .eq("students.auth_user_id", usuario.id)
      .in("course_id", PLATFORM_COURSE_IDS),
    client.from("courses")
      .select("id,title,description,cover_path,status")
      .in("id", PLATFORM_COURSE_IDS),
    client.from("materials")
      .select("id,course_id,type,title,description,format,duration,sort_order,public_url")
      .in("course_id", PLATFORM_COURSE_IDS)
      .order("sort_order", { ascending: true })
  ]);

  const { data: student, error: studentError } = studentResult;
  if (studentError) throw new Error(studentError.message);
  if (!student) throw new Error("Este login ainda não possui perfil de aluno.");
  let accessRows = accessResult.data;
  if (accessResult.error) {
    const fallback = await client.from("course_access")
      .select("course_id,valid_until,granted_at,source")
      .eq("student_id", student.id)
      .in("course_id", PLATFORM_COURSE_IDS);
    if (fallback.error) throw new Error(fallback.error.message);
    accessRows = fallback.data;
  }

  const today = new Date().toISOString().slice(0, 10);
  const activeRows = (accessRows || []).filter(row => !row.valid_until || row.valid_until >= today);
  const courseIds = [...new Set(activeRows.map(item => item.course_id).filter(Boolean))];

  const accessByCourse = new Map(activeRows.map(item => [item.course_id, item]));
  const materialsByCourse = groupRowsBy(materialsResult.error ? [] : materialsResult.data || [], "course_id");
  const remoteCourses = new Map((coursesResult.data || []).map(course => [course.id, course]));

  state.aluno = { id: student.id, nome: student.name, email: student.email };

  state.cursos = courseIds.map(courseId => {
    const course = remoteCourses.get(courseId);
    const access = accessByCourse.get(courseId);
    return {
      id: courseId,
      titulo: course?.title || courseId,
      capa: course?.cover_path || DEFAULT_COVER,
      descricao: course?.description || "",
      liberado_em: (access?.granted_at || "").slice(0, 10),
      validade_ate: access?.valid_until || "",
      materiais: (materialsByCourse.get(courseId) || []).map(mapRemoteMaterial).filter(item => item.tipo !== "certificado")
    };
  });
  FREE_COURSES.forEach(curso => {
    state.cursos.push({ ...curso, materiais: curso.materiais.map(item => ({ ...item, gratuito: true })) });
  });
  updateCourseProgress();
}

function mapRemoteMaterial(item) {
  return {
    id: item.id,
    tipo: item.type,
    formato: item.format || item.type,
    titulo: item.title,
    descricao: item.description,
    duracao: item.duration,
    url: item.public_url || "#"
  };
}

function groupRowsBy(rows, key) {
  return rows.reduce((groups, row) => {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
    return groups;
  }, new Map());
}

function setLoginStatus(message = "", isError = false) {
  const status = document.querySelector("#loginStatus");
  if (!status) return;
  status.style.display = message ? "block" : "none";
  status.textContent = message;
  status.classList.toggle("is-error", Boolean(isError));
}

function getAuthErrorMessage(error, fallback) {
  const raw = [error?.message, error?.error_description, error?.error, typeof error === "string" ? error : ""]
    .filter(Boolean).join(" ").trim();
  const message = raw && raw !== "{}" ? raw : fallback;
  if (/rate limit|too many|email rate/i.test(message)) return "Limite de envio de e-mail atingido. Aguarde alguns minutos e tente novamente.";
  if (/signup|not allowed|user not found|invalid login/i.test(message)) return "Este e-mail ainda não está cadastrado como aluno.";
  if (/smtp|email provider|mail|send|retryable|fetch/i.test(message)) return "Não foi possível enviar o e-mail agora. Tente novamente em instantes.";
  return message || fallback;
}

function renderRoute() {
  if (!state.isAuthenticated) {
    renderLogin();
    return;
  }

  const hash = window.location.hash.replace("#", "") || "dashboard";
  const [view, id] = hash.split("/");
  updateActiveNav(view);

  if (view === "curso" && id) renderCourse(id);
  else if (view === "notificacoes") renderNotifications();
  else if (view === "perfil") renderProfile();
  else renderDashboard();
}

function updateActiveNav(view) {
  document.querySelectorAll("[data-nav]").forEach(link => {
    link.classList.toggle("is-active", link.dataset.nav === view || (view === "curso" && link.dataset.nav === "dashboard"));
  });
}

function getSaudacao() {
  const hora = new Date().getHours();
  if (hora < 12) return "Bom dia";
  if (hora < 18) return "Boa tarde";
  return "Boa noite";
}

function getIniciais() {
  return String(state.aluno?.nome || "?").split(" ").filter(Boolean).slice(0, 2).map(parte => parte[0].toUpperCase()).join("");
}

function renderAvatar(className) {
  return `<span class="${className}">${state.avatarUrl
    ? `<img src="${escapeAttribute(state.avatarUrl)}" alt="" />`
    : `<span>${escapeHtml(getIniciais())}</span>`}</span>`;
}

function renderDashboard() {
  const cursos = getAccessibleCourses();
  const nextCourse = cursos.find(curso => Number(curso.progresso || 0) < 100) || cursos[0];
  app.innerHTML = `
    ${renderPriorityBanner()}
    <section class="dash-head">
      <div>
        <p class="eyebrow">A&amp;M Educação</p>
        <h1>${getSaudacao()}, ${escapeHtml(String(state.aluno.nome || "").split(" ")[0])}</h1>
      </div>
      <a class="avatar-link" href="#perfil" aria-label="Meu perfil">${renderAvatar("avatar")}</a>
    </section>

    ${nextCourse ? `
    <section class="continue-card">
      <div>
        <p class="eyebrow">Continue de onde parou</p>
        <strong>${escapeHtml(nextCourse.titulo)}</strong>
      </div>
      <a class="primary-button" href="#curso/${escapeAttribute(nextCourse.id)}">Acessar curso</a>
    </section>` : ""}

    ${cursos.length ? `
    <section class="course-bands">
      <p class="eyebrow">Seus cursos</p>
      ${cursos.map(renderCourseBand).join("")}
    </section>` : renderEmptyContent()}
  `;
}

function renderCourseBand(curso) {
  const proxima = getNextPendingLesson(curso);
  return `
    <a class="course-band" href="#curso/${escapeAttribute(curso.id)}">
      <img src="${escapeAttribute(curso.capa)}" alt="" />
      <div class="course-band-body">
        <strong>${escapeHtml(curso.titulo)}</strong>
        ${curso.descricao ? `<p>${escapeHtml(curso.descricao)}</p>` : ""}
        ${curso.gratuito
          ? `<small>${curso.aulasTotal} ${curso.aulasTotal === 1 ? "aula gratuita" : "aulas gratuitas"}</small>`
          : `<small>${proxima ? `Próxima aula: ${escapeHtml(proxima.titulo)}${proxima.duracao ? ` · ${escapeHtml(proxima.duracao)}` : ""}` : `${curso.aulasConcluidas} de ${curso.aulasTotal} aulas concluídas`}</small>
        <div class="progress-bar"><span style="width: ${Number(curso.progresso || 0)}%"></span></div>`}
      </div>
      <span class="course-band-cta">Acessar</span>
    </a>`;
}

function getNextPendingLesson(curso) {
  return (curso.materiais || []).find(item => item.tipo === "video" && !isVideoReleased(item));
}

function renderEmptyContent() {
  return `
    <section class="empty-state">
      <p class="eyebrow">Acesso em liberação</p>
      <h2>Nenhum curso liberado ainda</h2>
      <p>Assim que a A&amp;M Educação liberar o seu acesso ao Método TDOC, o curso aparece aqui.</p>
      <a class="primary-button" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">Falar com a A&amp;M</a>
    </section>
  `;
}

function renderCourse(id) {
  const curso = getAccessibleCourses().find(item => item.id === id);
  if (!curso) {
    app.innerHTML = renderEmptyContent();
    return;
  }

  const groups = groupByType(curso.materiais);
  const videos = groups.video || [];
  app.innerHTML = `
    <section class="course-hero">
      <div>
        <a class="text-link" href="#dashboard">Voltar para meus cursos</a>
        <p class="eyebrow">Curso</p>
        <h1>${escapeHtml(curso.titulo)}</h1>
        ${curso.descricao ? `<p>${escapeHtml(curso.descricao)}</p>` : ""}
      </div>
      <img src="${escapeAttribute(curso.capa)}" alt="" />
    </section>
    ${renderCourseVideoStation(curso, videos)}
    ${renderCourseMaterials(groups)}
  `;
  bindCoursePlaylist(curso);
  bindCompletionControls();
}

function renderCourseMaterials(groups) {
  const content = Object.keys(materialLabels)
    .filter(type => type !== "video")
    .map(type => renderMaterialGroup(type, groups[type] || []))
    .join("");
  if (!content.trim()) return "";
  return `
    <section class="course-materials">
      <p class="eyebrow">Acesso aos materiais</p>
      <h2>Materiais do curso</h2>
      <div class="materials-stack">${content}</div>
    </section>
  `;
}

function renderMaterialGroup(type, items) {
  if (!items.length) return "";
  return `
    <section class="material-group">
      <h3>${materialLabels[type]}</h3>
      <div class="material-list">${items.map(renderMaterialItem).join("")}</div>
    </section>
  `;
}

function renderLockedPlaceholder(video) {
  return `
    <div class="video-placeholder">
      <span>Em breve</span>
      <strong>${escapeHtml(video?.titulo || "Aulas em preparação")}</strong>
      <small>${escapeHtml(video?.duracao || "Esta aula será liberada em breve.")}</small>
    </div>`;
}

function renderCourseVideoFrame(video) {
  return `<iframe src="${escapeAttribute(video.url)}" title="${escapeAttribute(video.titulo)}" allow="accelerometer;gyroscope;autoplay;encrypted-media;picture-in-picture" allowfullscreen></iframe>`;
}

function renderCourseVideoStation(curso, videos) {
  if (!videos.length) {
    return `<section class="video-station is-empty">${renderLockedPlaceholder(null)}</section>`;
  }

  const activeVideo = videos.find(isVideoReleased) || videos[0];
  return `
    <section class="video-station" aria-label="Aulas do curso ${escapeAttribute(curso.titulo)}">
      <div class="video-main">
        <div class="video-frame" id="courseVideoFrame">
          ${isVideoReleased(activeVideo) ? renderCourseVideoFrame(activeVideo) : renderLockedPlaceholder(activeVideo)}
        </div>
        <div class="video-copy">
          <span class="chip">Aula em destaque</span>
          <h2 id="courseVideoTitle">${escapeHtml(activeVideo.titulo)}</h2>
          <p id="courseVideoDescription">${escapeHtml(activeVideo.descricao || activeVideo.duracao || "")}</p>
          <div id="courseVideoCompletion">${renderMaterialCompletionControl(activeVideo)}</div>
        </div>
      </div>
      <aside class="video-playlist" aria-label="Lista de aulas">
        <div class="video-playlist-head">
          <span>Aulas</span>
          <strong>${videos.length} aula(s)</strong>
        </div>
        <div class="video-playlist-list">
          ${videos.map((video, index) => renderVideoPlaylistItem(video, index, video.id === activeVideo.id)).join("")}
        </div>
      </aside>
    </section>
  `;
}

function isVideoReleased(item) {
  return Boolean(item?.url && item.url !== "#");
}

function renderVideoPlaylistItem(video, index, isActive) {
  const checked = isMaterialCompleted(video.id);
  return `
    <button class="video-thumb ${isActive ? "is-active" : ""}" type="button" data-playlist-video="${escapeAttribute(video.id)}">
      <b>${String(index + 1).padStart(2, "0")}</b>
      <span class="video-thumb-copy">
        <strong>${escapeHtml(video.titulo)}</strong>
        <small>${escapeHtml(video.duracao || "")}</small>
        ${video.gratuito ? "" : `<em data-playlist-status="${escapeAttribute(video.id)}">${!isVideoReleased(video) ? "Em breve" : checked ? "Concluída" : "Pendente"}</em>`}
      </span>
    </button>
  `;
}

function bindCoursePlaylist(curso) {
  document.querySelectorAll("[data-playlist-video]").forEach(button => {
    button.addEventListener("click", () => {
      const video = (curso.materiais || []).find(item => item.id === button.dataset.playlistVideo);
      if (!video) return;
      document.querySelectorAll("[data-playlist-video]").forEach(item => item.classList.toggle("is-active", item === button));
      document.querySelector("#courseVideoFrame").innerHTML = isVideoReleased(video) ? renderCourseVideoFrame(video) : renderLockedPlaceholder(video);
      document.querySelector("#courseVideoTitle").textContent = video.titulo;
      document.querySelector("#courseVideoDescription").textContent = video.descricao || video.duracao || "";
      document.querySelector("#courseVideoCompletion").innerHTML = renderMaterialCompletionControl(video);
      bindCompletionControls();
    });
  });
}

function renderMaterialItem(item) {
  const doneClass = isMaterialCompleted(item.id) ? " is-completed" : "";
  const released = isVideoReleased(item);
  const chip = item.tipo === "simulador" ? "Ferramenta" : String(item.formato || item.tipo).toUpperCase();
  return `
    <article class="material-item${doneClass}" data-material-card="${escapeAttribute(item.id)}">
      <div>
        <span class="chip">${escapeHtml(chip)}</span>
        <h4>${escapeHtml(item.titulo)}</h4>
        <p>${escapeHtml(item.descricao || "Material de apoio")}</p>
      </div>
      <div class="material-actions">
        ${released
          ? `<a class="secondary-button" href="${escapeAttribute(item.url)}" target="_blank" rel="noopener noreferrer">Abrir</a>`
          : `<span class="secondary-button is-disabled">Em breve</span>`}
        ${renderMaterialCompletionControl(item)}
      </div>
    </article>
  `;
}

function renderMaterialCompletionControl(item) {
  if (item.gratuito) return "";
  if (!isVideoReleased(item)) {
    return `<span class="completion-check is-locked"><span>Disponível após a liberação</span></span>`;
  }
  const checked = isMaterialCompleted(item.id);
  return `
    <label class="completion-check ${checked ? "is-checked" : ""}">
      <input type="checkbox" data-completion-material="${escapeAttribute(item.id)}" ${checked ? "checked" : ""}>
      <span>${checked ? "Concluído" : "Marcar como concluído"}</span>
    </label>
  `;
}

function bindCompletionControls() {
  document.querySelectorAll("[data-completion-material]").forEach(input => {
    if (input.dataset.completionBound === "true") return;
    input.dataset.completionBound = "true";
    input.addEventListener("change", event => {
      const materialId = event.currentTarget.dataset.completionMaterial;
      const completed = event.currentTarget.checked;
      setMaterialCompleted(materialId, completed);
      updateCourseProgress();
      updateCompletionUI(materialId, completed);
    });
  });
}

function updateCompletionUI(materialId, completed) {
  document.querySelectorAll(`[data-completion-material="${cssEscape(materialId)}"]`).forEach(input => {
    input.checked = completed;
    const label = input.closest(".completion-check");
    if (!label) return;
    label.classList.toggle("is-checked", completed);
    label.querySelector("span").textContent = completed ? "Concluído" : "Marcar como concluído";
  });
  document.querySelectorAll(`[data-material-card="${cssEscape(materialId)}"]`).forEach(card => card.classList.toggle("is-completed", completed));
  document.querySelectorAll(`[data-playlist-status="${cssEscape(materialId)}"]`).forEach(status => {
    status.textContent = completed ? "Concluída" : "Pendente";
  });
}

function renderProfile() {
  app.innerHTML = `
    <section class="profile-head">
      ${renderAvatar("avatar avatar-lg")}
      <div>
        <p class="eyebrow">Perfil</p>
        <h1>${escapeHtml(state.aluno.nome)}</h1>
        <p class="muted">${escapeHtml(state.aluno.email)}</p>
        <label class="secondary-button file-button">
          Editar foto do perfil
          <input type="file" id="avatarFile" accept="image/jpeg,image/png,image/webp" />
        </label>
        <p id="avatarStatus" class="muted small"></p>
      </div>
    </section>
    <section class="info-panel">
      <h2>Dados do aluno</h2>
      <dl>
        <div><dt>E-mail</dt><dd>${escapeHtml(state.aluno.email)}</dd></div>
        <div><dt>Cursos liberados</dt><dd>${state.cursos.length}</dd></div>
        ${state.cursos.map(curso => `
        <div><dt>${escapeHtml(curso.titulo)}</dt><dd>${curso.gratuito ? "Gratuito" : `${curso.aulasConcluidas} de ${curso.aulasTotal} aulas concluídas`}${curso.validade_ate ? ` · acesso até ${formatDate(curso.validade_ate)}` : ""}</dd></div>`).join("")}
      </dl>
    </section>
  `;

  document.querySelector("#avatarFile").addEventListener("change", async event => {
    const arquivo = event.currentTarget.files?.[0];
    const status = document.querySelector("#avatarStatus");
    if (!arquivo) return;
    if (arquivo.size > 5 * 1024 * 1024) {
      status.textContent = "A imagem deve ter até 5 MB.";
      return;
    }
    status.textContent = "Enviando foto...";
    try {
      await enviarAvatar(arquivo);
      renderProfile();
      document.querySelector("#avatarStatus").textContent = "Foto atualizada.";
    } catch (error) {
      status.textContent = error.message || "Não foi possível enviar a foto.";
    }
  });
}

async function loadAvatar() {
  const { data } = await client.auth.getSession();
  const uid = data.session?.user?.id;
  state.avatarUid = uid || "";
  state.avatarUrl = "";
  if (!uid) return;

  const bucket = client.storage.from("avatars");
  const { data: arquivos, error } = await bucket.list(uid, { search: "avatar.jpg" });
  if (error) return;
  const arquivo = (arquivos || []).find(item => item.name === "avatar.jpg");
  if (!arquivo) return;
  const { data: publica } = bucket.getPublicUrl(`${uid}/avatar.jpg`);
  state.avatarUrl = `${publica.publicUrl}?v=${encodeURIComponent(arquivo.updated_at || Date.now())}`;
}

async function enviarAvatar(arquivo) {
  if (!state.avatarUid) throw new Error("Sessão expirada. Entre novamente.");
  const imagem = await createImageBitmap(arquivo);
  const lado = 256;
  const escala = Math.max(lado / imagem.width, lado / imagem.height);
  const largura = imagem.width * escala;
  const altura = imagem.height * escala;
  const canvas = document.createElement("canvas");
  canvas.width = lado;
  canvas.height = lado;
  canvas.getContext("2d").drawImage(imagem, (lado - largura) / 2, (lado - altura) / 2, largura, altura);
  imagem.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
  const { error } = await client.storage.from("avatars").upload(`${state.avatarUid}/avatar.jpg`, blob, { upsert: true, contentType: "image/jpeg" });
  if (error) throw new Error(error.message || "Não foi possível enviar a foto.");
  await loadAvatar();
}

function getAccessibleCourses() {
  updateCourseProgress();
  return state.cursos;
}

function updateCourseProgress() {
  state.cursos.forEach(curso => {
    const items = (curso.materiais || []).filter(item => item.tipo !== "certificado");
    const completed = items.filter(item => isMaterialCompleted(item.id)).length;
    curso.aulasTotal = items.length;
    curso.aulasConcluidas = completed;
    curso.progresso = !items.length ? 0 : completed === items.length ? 100 : Math.min(99, Math.round((completed / items.length) * 100));
  });
}

function getMaterialCompletionKey(materialId) {
  return `${materialCompletionPrefix}:${state.aluno?.id || "anon"}:${materialId}`;
}

function isMaterialCompleted(materialId) {
  return localStorage.getItem(getMaterialCompletionKey(materialId)) === "1";
}

function setMaterialCompleted(materialId, completed) {
  if (completed) localStorage.setItem(getMaterialCompletionKey(materialId), "1");
  else localStorage.removeItem(getMaterialCompletionKey(materialId));
}

function groupByType(items) {
  return items.reduce((groups, item) => {
    groups[item.tipo] = groups[item.tipo] || [];
    groups[item.tipo].push(item);
    return groups;
  }, {});
}

async function loadNotifications() {
  if (!state.aluno?.id) return;
  const anteriores = (state.notifications || []).filter(item => !item.lida && !item.apagada).length;

  const [mensagens, leituras] = await Promise.all([
    client.from("notifications")
      .select("id,title,body,created_at,priority")
      .eq("platform", PLATFORM_ID)
      .order("created_at", { ascending: false })
      .limit(50),
    client.from("notification_reads")
      .select("notification_id,deleted_at,purged_at")
      .eq("student_id", state.aluno.id)
  ]);
  if (mensagens.error) return;

  const registros = new Map((leituras.data || []).map(item => [item.notification_id, item]));
  state.notifications = (mensagens.data || [])
    .filter(item => !registros.get(item.id)?.purged_at)
    .map(item => ({ ...item, lida: Boolean(registros.get(item.id)), apagada: Boolean(registros.get(item.id)?.deleted_at) }));
  atualizarBadgeNotificacoes();

  const naoLidas = state.notifications.filter(item => !item.lida && !item.apagada).length;
  if (naoLidas > anteriores && location.hash !== "#notificacoes") mostrarAvisoNotificacao(naoLidas - anteriores);
}

function iniciarNotificacoes() {
  if (notificationsTimer) return;
  notificationsTimer = setInterval(() => loadNotifications().catch(() => {}), 60000);
}

function atualizarBadgeNotificacoes() {
  const badge = document.querySelector("#notificationBadge");
  if (!badge) return;
  const naoLidas = (state.notifications || []).filter(item => !item.lida && !item.apagada).length;
  badge.textContent = naoLidas > 99 ? "99+" : String(naoLidas);
  badge.hidden = naoLidas === 0;
}

function mostrarAvisoNotificacao(quantidade) {
  const aviso = document.createElement("a");
  aviso.className = "notify-toast";
  aviso.href = "#notificacoes";
  aviso.textContent = quantidade === 1 ? "Você tem uma nova mensagem" : `Você tem ${quantidade} novas mensagens`;
  document.body.appendChild(aviso);
  setTimeout(() => aviso.remove(), 6000);
}

async function marcarNotificacoesLidas(ids) {
  const pendentes = (state.notifications || []).filter(item => ids.includes(item.id) && !item.lida);
  if (!pendentes.length) return;
  const { error } = await client.from("notification_reads").upsert(
    pendentes.map(item => ({ notification_id: item.id, student_id: state.aluno.id, read_at: new Date().toISOString() })),
    { onConflict: "notification_id,student_id" }
  );
  if (error) throw error;
  pendentes.forEach(item => { item.lida = true; });
  atualizarBadgeNotificacoes();
}

async function alterarLixeira(id, paraLixeira) {
  const item = (state.notifications || []).find(mensagem => mensagem.id === id);
  if (!item) return;
  item.apagada = paraLixeira;
  item.lida = true;
  atualizarBadgeNotificacoes();
  await client.from("notification_reads").upsert(
    { notification_id: id, student_id: state.aluno.id, read_at: new Date().toISOString(), deleted_at: paraLixeira ? new Date().toISOString() : null },
    { onConflict: "notification_id,student_id" }
  );
}

async function excluirDefinitivamente(id) {
  state.notifications = (state.notifications || []).filter(mensagem => mensagem.id !== id);
  atualizarBadgeNotificacoes();
  const agora = new Date().toISOString();
  await client.from("notification_reads").upsert(
    { notification_id: id, student_id: state.aluno.id, read_at: agora, deleted_at: agora, purged_at: agora },
    { onConflict: "notification_id,student_id" }
  );
}

function renderPriorityBanner() {
  const pendente = (state.notifications || []).find(item => item.priority === "prioritaria" && !item.lida && !item.apagada);
  if (!pendente) return "";
  return `
    <section class="priority-banner" role="status">
      <div>
        <p class="eyebrow">Aviso importante</p>
        <strong>${escapeHtml(pendente.title)}</strong>
        <p>${formatText(pendente.body || "")}</p>
      </div>
      <button class="ghost-button" type="button" data-priority-close="${escapeAttribute(pendente.id)}">Fechar</button>
    </section>`;
}

function renderNotifications() {
  const todas = state.notifications || [];
  const caixa = todas.filter(item => !item.apagada);
  const lixeira = todas.filter(item => item.apagada);
  const lista = state.notificationShowDeleted ? lixeira : caixa;

  if (!lista.some(item => item.id === state.notificationSelectedId)) state.notificationSelectedId = lista[0]?.id || null;
  const selecionada = todas.find(item => item.id === state.notificationSelectedId);
  if (selecionada && !selecionada.lida) marcarNotificacoesLidas([selecionada.id]).catch(() => {});
  const naoLidas = caixa.filter(item => !item.lida).length;

  app.innerHTML = `
    <section class="page-header">
      <p class="eyebrow">Comunicados</p>
      <h1>${state.notificationShowDeleted ? "Lixeira" : "Notificações"}</h1>
      <p class="muted">${state.notificationShowDeleted
        ? (lixeira.length ? "Mensagens apagadas. Você pode restaurar ou excluir de vez." : "A lixeira está vazia.")
        : (naoLidas === 0 ? "Você não tem mensagens não lidas." : `${naoLidas} ${naoLidas === 1 ? "mensagem não lida" : "mensagens não lidas"}.`)}</p>
    </section>
    ${lista.length
      ? `<section class="mail-layout">
           <div>
             <ul class="mail-list">
               ${lista.map(item => `
                 <li>
                   <button type="button" class="mail-row ${item.lida ? "is-read" : "is-unread"} ${item.id === state.notificationSelectedId ? "is-selected" : ""}" data-notification-id="${escapeAttribute(item.id)}">
                     <span class="mail-status">${item.apagada ? "Lixeira" : item.lida ? "Lida" : "Não lida"}</span>
                     <strong>${escapeHtml(item.title)}</strong>
                     <small>${formatDate(String(item.created_at).slice(0, 10))}</small>
                   </button>
                 </li>`).join("")}
             </ul>
             <button class="text-link" type="button" data-notification-toggle-deleted>
               ${state.notificationShowDeleted ? "Voltar às mensagens" : `Lixeira (${lixeira.length})`}
             </button>
           </div>
           <article class="mail-reader" aria-live="polite">
             ${selecionada ? `
               <div class="mail-reader-head">
                 <div>
                   <p class="eyebrow">${selecionada.priority === "prioritaria" ? "Prioritária" : "Mensagem"} · ${formatDate(String(selecionada.created_at).slice(0, 10))}</p>
                   <h2>${escapeHtml(selecionada.title)}</h2>
                 </div>
                 ${selecionada.apagada
                   ? `<div class="mail-actions">
                        <button class="secondary-button" type="button" data-notification-restore="${escapeAttribute(selecionada.id)}">Restaurar</button>
                        <button class="ghost-button" type="button" data-notification-purge="${escapeAttribute(selecionada.id)}">Excluir de vez</button>
                      </div>`
                   : `<button class="ghost-button" type="button" data-notification-delete="${escapeAttribute(selecionada.id)}">Apagar</button>`}
               </div>
               <div class="mail-body"><p>${formatText(selecionada.body || "")}</p></div>` : ""}
           </article>
         </section>`
      : `<section class="empty-state">
           <h2>${state.notificationShowDeleted ? "A lixeira está vazia" : "Nenhuma notificação"}</h2>
           <p>${state.notificationShowDeleted ? "Mensagens apagadas aparecem aqui." : "Quando houver uma mensagem para você, ela aparece aqui."}</p>
           ${state.notificationShowDeleted ? `<button class="secondary-button" type="button" data-notification-toggle-deleted>Voltar às mensagens</button>` : ""}
         </section>`}
  `;
}

document.addEventListener("click", event => {
  const linha = event.target.closest("[data-notification-id]");
  if (linha) {
    state.notificationSelectedId = linha.dataset.notificationId;
    renderNotifications();
    return;
  }

  const fechar = event.target.closest("[data-priority-close]");
  if (fechar) {
    marcarNotificacoesLidas([fechar.dataset.priorityClose]).catch(() => {});
    fechar.closest(".priority-banner")?.remove();
    return;
  }

  const apagar = event.target.closest("[data-notification-delete]");
  if (apagar) {
    const id = apagar.dataset.notificationDelete;
    const caixa = (state.notifications || []).filter(item => !item.apagada);
    const posicao = caixa.findIndex(item => item.id === id);
    const proxima = caixa[posicao + 1] || caixa[posicao - 1];
    alterarLixeira(id, true).catch(() => {});
    state.notificationSelectedId = proxima?.id || null;
    renderNotifications();
    return;
  }

  const restaurar = event.target.closest("[data-notification-restore]");
  if (restaurar) {
    alterarLixeira(restaurar.dataset.notificationRestore, false).catch(() => {});
    state.notificationSelectedId = restaurar.dataset.notificationRestore;
    renderNotifications();
    return;
  }

  const purgar = event.target.closest("[data-notification-purge]");
  if (purgar) {
    if (!window.confirm("Excluir esta mensagem de vez? Ela não poderá ser restaurada.")) return;
    const id = purgar.dataset.notificationPurge;
    const restantes = (state.notifications || []).filter(item => item.apagada && item.id !== id);
    excluirDefinitivamente(id).catch(() => {});
    state.notificationSelectedId = restantes[0]?.id || null;
    renderNotifications();
    return;
  }

  if (event.target.closest("[data-notification-toggle-deleted]")) {
    state.notificationShowDeleted = !state.notificationShowDeleted;
    state.notificationSelectedId = null;
    renderNotifications();
  }
});

function formatText(value) {
  return escapeHtml(value).replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br>");
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(value));
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(String(value || ""));
  return String(value || "").replace(/["\\]/g, "\\$&");
}

boot();
