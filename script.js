// Endereço da API (server.js). Se o site for aberto pelo próprio servidor (localhost:3000), usa ele.
const API_URL = location.port === '3000' ? '/api' : 'https://trampolim.onrender.com/api';

// Estado do app. Os dados ficam no banco; o navegador guarda só a sessão desta aba.
const estadoApp = {
    usuarioConectado: false,
    leitorAudioLigado: false,
    candidaturasEfetuadas: [],
    cursosConcluidos: [],
    nomeUsuario: "",
    telefoneUsuario: "",
    sexoUsuario: "",
};
const sessao = { token: '', tipo: '' };
let minhasCandidaturas = [];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const valor = id => (document.getElementById(id)?.value || '').trim();
const texto = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };

// ===== Comunicação com o servidor =====
async function api(caminho, { metodo = 'GET', corpo } = {}) {
    // O plano grátis do Render "dorme": avisa se a primeira resposta demorar
    const demora = setTimeout(() => avisarTopo('Acordando o servidor, isso pode levar até 1 minuto...'), 4000);
    const controle = new AbortController();
    const limite = setTimeout(() => controle.abort(), 75000);
    const headers = {};
    if (corpo) headers['Content-Type'] = 'application/json';
    if (sessao.token) headers['Authorization'] = 'Bearer ' + sessao.token;
    try {
        const resposta = await fetch(API_URL + caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined, signal: controle.signal });
        const dados = await resposta.json().catch(() => null);
        if (!resposta.ok || !dados) {
            const erro = new Error(dados?.erro || 'O servidor não respondeu como esperado.');
            erro.status = resposta.status;
            throw erro;
        }
        return dados;
    } catch (erro) {
        if (!erro.status) erro.message = 'Não foi possível falar com o servidor. Tente novamente.';
        throw erro;
    } finally {
        clearTimeout(demora);
        clearTimeout(limite);
    }
}

// Sessão expirada volta para a tela de entrar; outros erros só avisam
function tratarErro(erro) {
    console.error(erro);
    if (erro.status === 401 && sessao.token) { encerrarSessao(); mudarParaTela('entrar'); }
    avisarTopo(erro.message);
}

// Trava o botão do formulário enquanto salva (evita cadastro em dobro)
async function comBotaoTravado(form, tarefa) {
    const botao = form?.querySelector('[type="submit"]');
    if (botao?.disabled) return;
    const rotulo = botao?.textContent;
    if (botao) { botao.disabled = true; botao.textContent = 'Salvando...'; }
    try { await tarefa(); }
    catch (erro) { tratarErro(erro); }
    finally { if (botao) { botao.disabled = false; if (botao.textContent === 'Salvando...') botao.textContent = rotulo; } }
}

function guardarSessao(token, tipo) {
    Object.assign(sessao, { token, tipo });
    try { sessionStorage.setItem('trampolim-sessao', JSON.stringify({ token, tipo })); } catch (e) {}
}
function encerrarSessao() {
    Object.assign(sessao, { token: '', tipo: '' });
    try { sessionStorage.removeItem('trampolim-sessao'); } catch (e) {}
    estadoApp.usuarioConectado = false;
}

// Sistema de navegação entre telas
function mudarParaTela(nomeTela) {
    const telas = {
        'landing': 'tela-landing', 'entrar': 'tela-entrar', 'login': 'tela-login', 'cadastro-empresa': 'tela-cadastro-empresa',
        'onboarding': 'tela-onboarding', 'vagas': 'painel-dashboard', 'empresa': 'painel-empresa'
    };
    Object.values(telas).forEach(id => { const el = document.getElementById(id); if (el) el.classList.add('hidden'); });
    const alvo = document.getElementById(telas[nomeTela]);
    if (alvo) alvo.classList.remove('hidden');
    const logado = nomeTela === 'vagas' || nomeTela === 'empresa';
    const btnEntrar = document.getElementById('btn-entrar-topo');
    if (btnEntrar) btnEntrar.classList.toggle('hidden', logado || nomeTela === 'entrar');
    if (nomeTela === 'vagas') mudarParaAba('vagas');
    if (nomeTela === 'empresa') mudarParaAbaEmpresa('geral');
    window.scrollTo(0, 0);
}

// Sistema de navegação entre abas
function mudarParaAba(nomeAba) {
    const abas = ['inicio', 'vagas', 'candidaturas', 'mensagens', 'perfil', 'cursos', 'ajustes'];
    atualizarResumo();
    if (nomeAba === 'mensagens') carregarConversas('cand');

    abas.forEach(aba => {
        const elementoAba = document.getElementById(`aba-${aba}`);
        const btnLateral = document.getElementById(`btn-lateral-${aba}`);
        const btnMobile = document.getElementById(`btn-mobile-${aba}`);

        if (aba === nomeAba) {
            if (elementoAba) elementoAba.classList.remove('hidden');
            if (btnLateral) btnLateral.classList.add('ativo');
            if (btnMobile) btnMobile.classList.add('ativo');
        } else {
            if (elementoAba) elementoAba.classList.add('hidden');
            if (btnLateral) btnLateral.classList.remove('ativo');
            if (btnMobile) btnMobile.classList.remove('ativo');
        }
    });
}

// ===== Candidato: cadastro, entrada e saída =====
function fazerLogin(event) {
    event.preventDefault();
    const id = valor('campo-email');
    let genero = document.getElementById('login-sexo').value || 'Não informado';
    if (genero === 'Outro' && valor('campo-sexo')) genero = `Outro (${valor('campo-sexo')})`;

    comBotaoTravado(event.target, async () => {
        const r = await api('/cadastro', { metodo: 'POST', corpo: {
            nome: valor('campo-nome'),
            telefone: valor('campo-numero'),
            genero,
            email: id.includes('@') ? id : null,
            cpf: id.includes('@') ? null : id,
            senha: document.getElementById('campo-senha').value
        }});
        event.target.reset();
        verificarGenero();
        guardarSessao(r.token, 'candidato');
        entrarComoCandidato(r.usuario);
        avisarTopo('Cadastro salvo no banco de dados.');
    });
}

function mostrarNomeUsuario(nome) { texto('sidebar-nome', nome); texto('mobile-nome', nome); }

function prepararPainelCandidato(u) {
    Object.assign(estadoApp, { usuarioConectado: true, nomeUsuario: u.nome, telefoneUsuario: u.telefone, sexoUsuario: u.genero,
        candidaturasEfetuadas: [], cursosConcluidos: (u.cursos || []).map(String) });
    minhasCandidaturas = [];
    Object.entries(NEC_PERFIL).forEach(([id, n]) => { document.getElementById(id).checked = (u.necessidades || []).includes(n); });
    document.getElementById('upload-comprovante').value = '';
    texto('nome-arquivo-selecionado', u.laudo ? '📄 ' + u.laudo : 'Nenhum arquivo selecionado');
    mostrarNomeUsuario(u.nome);
    const fone = u.telefone && u.telefone !== 'Não informado' ? u.telefone : '';
    [['conta-nome', u.nome], ['conta-telefone', fone], ['conta-cidade', u.cidade || ''], ['conta-excluir-senha', '']]
        .forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
    texto('msg-conta', '');
    resetarChat('cand');
}

function entrarComoCandidato(u) {
    prepararPainelCandidato(u);
    mudarParaTela('vagas');
    mudarParaAba('inicio');
    carregarVagasDoBanco();
    carregarCursosDoBanco();
    carregarCandidaturas();
    carregarConversas('cand');
}

function fazerLogout() {
    encerrarSessao();
    Object.assign(estadoApp, { candidaturasEfetuadas: [], cursosConcluidos: [], nomeUsuario: "", telefoneUsuario: "", sexoUsuario: "" });
    minhasCandidaturas = [];
    resetarChat('cand');
    document.getElementById('container-vagas').innerHTML = '';
    document.getElementById('container-cursos').innerHTML = '';
    mostrarNomeUsuario('Utilizador');
    mudarParaTela('landing');
}

function verificarGenero() {
    const selectSexo = document.getElementById('login-sexo');
    const areaOutro = document.getElementById('area-outro-genero');
    const inputSexo = document.getElementById('campo-sexo');
    
    if (selectSexo && areaOutro) {
        if (selectSexo.value === "Outro") {
            areaOutro.classList.remove('hidden');
            if (inputSexo) inputSexo.required = true;
        } else {
            areaOutro.classList.add('hidden');
            if (inputSexo) {
                inputSexo.value = "";
                inputSexo.required = false;
            }
        }
    }
}

// ===== Vagas, cursos e candidaturas =====
async function carregarVagasDoBanco() {
    try {
        definirVagas(await api('/vagas'));
    } catch (erro) {
        console.error('Erro ao buscar vagas:', erro);
        definirVagas([]);
        document.getElementById('container-vagas').innerHTML = '<p class="vazio-aba">Não foi possível carregar as vagas. Tente novamente em instantes.</p>';
        avisarTopo(erro.message);
    }
}

async function carregarCursosDoBanco() {
    try {
        const cursos = await api('/cursos');
        carregarCursos(cursos.length ? cursos : CURSOS_DEMO);
    } catch (erro) {
        console.error('Erro ao buscar cursos:', erro);
        carregarCursos(CURSOS_DEMO);
    }
    atualizarResumo();
}

async function carregarCandidaturas() {
    if (!sessao.token) { atualizarResumo(); return; }
    const token = sessao.token;
    try {
        const lista = await api('/candidaturas');
        if (token !== sessao.token) return;
        minhasCandidaturas = lista;
        estadoApp.candidaturasEfetuadas = lista.map(c => c.vaga_id);
        carregarVagas(window.listaVagasGlobal || []);
        atualizarResumo();
    } catch (erro) { tratarErro(erro); }
}

function definirVagas(lista) {
    window.listaVagasGlobal = lista;
    carregarVagas(lista);
    atualizarResumo();
}

function carregarVagas(listaDeVagas) {
    const container = document.getElementById('container-vagas');
    if (!container) return;
    if (!listaDeVagas.length) {
        container.innerHTML = `<p class="vazio-aba">Nenhuma vaga aberta no momento.</p>`;
        return;
    }
    container.innerHTML = listaDeVagas.map(vaga => {
        const tags = Array.isArray(vaga.tags) ? vaga.tags : String(vaga.tags || '').split(',');
        const jaCandidatado = estadoApp.candidaturasEfetuadas.includes(String(vaga.id));
        return `
            <div class="card-vaga">
                <div class="vaga-conteudo">
                    <span class="vaga-empresa">${esc(vaga.empresa || 'Empresa Não Informada')}</span>
                    <h3 class="vaga-titulo">${esc(vaga.cargo || 'Vaga Sem Título')}</h3>
                    <p class="vaga-info">📍 ${esc(vaga.local || 'Não especificado')} | Salário: ${esc(vaga.salario || 'Não informado')}</p>
                    <div>${tags.filter(t => t.trim()).map(t => `<span class="card-tag">${esc(t.trim())}</span>`).join('')}</div>
                    <p class="vaga-descricao">${esc(vaga.descricao || 'Sem descrição disponível.')}</p>
                </div>
                <div class="vaga-botoes-container">
                    <button data-id="${esc(vaga.id)}" onclick="ouvirAudioVaga(this.dataset.id)" class="botao botao-secundario btn-audio-vaga" title="Ouvir descrição por áudio">🔊</button>
                    <button data-id="${esc(vaga.id)}" onclick="enviarInscricao(this.dataset.id)" ${jaCandidatado ? 'disabled' : ''} class="botao ${jaCandidatado ? 'botao-secundario' : 'botao-principal'} btn-candidatar-vaga">${jaCandidatado ? 'Candidatado ✓' : 'Candidatar-se'}</button>
                </div>
            </div>`;
    }).join('');
}

function carregarCursos(listaDeCursos) {
    const container = document.getElementById('container-cursos');
    if (!container) return;
    window.listaCursosGlobal = listaDeCursos;
    container.innerHTML = listaDeCursos.map(curso => {
        const visto = estadoApp.cursosConcluidos.includes(String(curso.id));
        return `
            <div class="card-curso">
                <div class="player-video">
                    <div class="video-overlay">
                        <button data-id="${esc(curso.id)}" onclick="assistirVideo(this.dataset.id)" class="botao botao-principal btn-play-video" aria-label="Assistir aula">▶</button>
                    </div>
                    <span class="video-palestrante-tag">🎤 ${esc(curso.palestrante || 'Trampolim')}</span>
                    <div class="legenda-video">
                        <p class="video-legenda-texto">${esc(curso.legenda || 'Sem descrição disponível')}</p>
                    </div>
                </div>
                <div class="curso-info-container">
                    <h4 class="curso-titulo">${esc(curso.titulo || 'Curso Sem Título')}</h4>
                    <div class="curso-progresso-wrapper">
                        <div class="curso-progresso-textos">
                            <span>Progresso do Utilizador</span>
                            <span>${visto ? 'Assistido ✓' : 'Não assistido'}</span>
                        </div>
                        <div class="curso-barra-fundo">
                            <div class="curso-barra-progresso" style="width: ${visto ? '100%' : '30%'};"></div>
                        </div>
                    </div>
                </div>
            </div>`;
    }).join('');
}

function assistirVideo(idCurso) {
    const curso = (window.listaCursosGlobal || []).find(c => String(c.id) === idCurso);
    if (!curso) return;
    if (!estadoApp.cursosConcluidos.includes(idCurso)) {
        estadoApp.cursosConcluidos.push(idCurso);
        if (sessao.token) api(`/cursos/${encodeURIComponent(idCurso)}/concluir`, { metodo: 'POST' }).catch(tratarErro);
    }
    carregarCursos(window.listaCursosGlobal);
    atualizarResumo();
    falarMensagemAudio(`Iniciando a aula de: ${curso.titulo}`);
}

const enviando = new Set();
async function enviarInscricao(idVaga) {
    if (estadoApp.candidaturasEfetuadas.includes(idVaga) || enviando.has(idVaga)) return;
    enviando.add(idVaga);
    try {
        await api('/candidaturas', { metodo: 'POST', corpo: { vaga_id: idVaga } });
        estadoApp.candidaturasEfetuadas.push(idVaga);
        document.getElementById('modal-sucesso').classList.remove('hidden');
        carregarVagas(window.listaVagasGlobal);
        await carregarCandidaturas();
    } catch (erro) {
        tratarErro(erro);
    } finally {
        enviando.delete(idVaga);
    }
}

function fecharModal() {
    document.getElementById('modal-sucesso').classList.add('hidden');
}

function alternarTamanhoLetra() {
    document.body.classList.toggle('texto-maior');
    const btnTexto = document.getElementById('btn-tamanho-letra');
    if (btnTexto) {
        btnTexto.innerText = document.body.classList.contains('texto-maior') ? "A-" : "A+";
    }
}

function alternarModoLeitura() {
    document.body.classList.toggle('modo-leitura');
    const btnLeitura = document.getElementById('btn-modo-leitura');
    if (btnLeitura) {
        btnLeitura.innerText = document.body.classList.contains('modo-leitura') ? "Desativar modo leitura" : "Ativar modo leitura";
    }
}

function alternarDaltonismo() {
    document.body.classList.toggle('modo-daltonismo');
    const btn = document.getElementById('btn-daltonismo');
    if (btn) {
        btn.innerText = document.body.classList.contains('modo-daltonismo') ? "Padrão do site" : "Otimizar cores";
    }
}

function alternarLeitorAudio() {
    estadoApp.leitorAudioLigado = !estadoApp.leitorAudioLigado;
    const botao = document.getElementById('botao-audio');

    if (estadoApp.leitorAudioLigado) {
        if (botao) {
            botao.classList.remove('btn-audio-inativo');
            botao.classList.add('btn-audio-ativo');
        }
        falarTextoAudio("O leitor de apoio está ativado. Clique nos botões de áudio para ler.");
    } else {
        if (botao) {
            botao.classList.remove('btn-audio-ativo');
            botao.classList.add('btn-audio-inativo');
        }
        pararAudio();
    }
}

function falarTextoAudio(textoParaFalar) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel(); 

    const fala = new SpeechSynthesisUtterance(textoParaFalar);
    fala.lang = 'pt-PT'; 
    fala.rate = 1.1;         

    const banner = document.getElementById('aviso-audio');
    const textoDoBanner = document.getElementById('texto-leitura');
    
    if (banner && textoDoBanner) {
        banner.classList.remove('hidden');
        textoDoBanner.innerText = textoParaFalar.length > 50 ? textoParaFalar.substring(0, 50) + "..." : textoParaFalar;
    }

    fala.onend = function() {
        if (banner) banner.classList.add('hidden');
    };

    window.speechSynthesis.speak(fala);
}

function pararAudio() {
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }
    const banner = document.getElementById('aviso-audio');
    if (banner) banner.classList.add('hidden');
}

function falarMensagemAudio(texto) {
    if (estadoApp.leitorAudioLigado) {
        falarTextoAudio(texto);
    }
}

function ouvirAudioVaga(idVaga) {
    const v = (window.listaVagasGlobal || []).find(x => String(x.id) === idVaga);
    if (v) falarTextoAudio(`Anúncio da vaga de: ${v.cargo}, na empresa ${v.empresa}. Verifique as marcas de suporte físico e remotos no painel.`);
}

function baixarFicheiro() {
    const tituloFicheiro = "relatorio_acessibilidade_trampolim.txt";

    const filtroRampa = document.getElementById('filtro-rampa');
    const filtroHome = document.getElementById('filtro-homeoffice');
    const filtroLibras = document.getElementById('filtro-libras');
    const filtroNeuro = document.getElementById('filtro-neurodiversidade');
    const filtroVisual = document.getElementById('filtro-visual');
    const filtroAuditiva = document.getElementById('filtro-auditiva');

    const rampaAtiva = filtroRampa && filtroRampa.checked ? "Necessita: Infraestrutura Física (Rampas/Elevadores)" : null;
    const homeofficeAtiva = filtroHome && filtroHome.checked ? "Necessita: Trabalho em Home Office / Remoto" : null;
    const librasAtiva = filtroLibras && filtroLibras.checked ? "Necessita: Tradução em Língua de Sinais (Libras)" : null;
    const neuroAtiva = filtroNeuro && filtroNeuro.checked ? "Necessita: Apoio à Neurodiversidade (Autismo, TDAH, etc.)" : null;
    const visualAtiva = filtroVisual && filtroVisual.checked ? "Necessita: Apoio para Deficiência Visual" : null;
    const auditivaAtiva = filtroAuditiva && filtroAuditiva.checked ? "Necessita: Apoio para Deficiência Auditiva" : null;

    const listaRequisitos = [rampaAtiva, homeofficeAtiva, librasAtiva, neuroAtiva, visualAtiva, auditivaAtiva].filter(Boolean);

    const inputLaudo = document.getElementById('upload-comprovante');
    const salvo = document.getElementById('nome-arquivo-selecionado').textContent;
    let nomeLaudoMedico = salvo.startsWith('📄 ') ? salvo.slice(3) : "Não anexado";
    if (inputLaudo && inputLaudo.files && inputLaudo.files.length > 0) {
        nomeLaudoMedico = inputLaudo.files[0].name;
    }

    let blocosInterface = [];

    const btnTamanho = document.getElementById('btn-tamanho-letra');
    if (document.body.classList.contains('fonte-grande') || document.body.classList.contains('texto-grande') || (btnTamanho && btnTamanho.textContent.includes('A-'))) {
        blocosInterface.push("- Letra Ampliada (A+): Ativo");
    }

    const btnLeitura = document.getElementById('btn-modo-leitura');
    if ((btnLeitura && btnLeitura.classList.contains('ativo')) || (btnLeitura && btnLeitura.textContent.toLowerCase().includes('desativar')) || (btnLeitura && btnLeitura.style.backgroundColor !== "")) {
        blocosInterface.push("- Modo Leitura Focada: Ativo");
    }

    const btnDaltonismo = document.getElementById('btn-daltonismo');
    if (btnDaltonismo && (
        btnDaltonismo.classList.contains('ativo') || 
        btnDaltonismo.classList.contains('active') ||
        btnDaltonismo.textContent.toLowerCase().includes('desativar') ||
        btnDaltonismo.textContent.toLowerCase().includes('padrão') ||
        btnDaltonismo.style.backgroundColor !== ""
    )) {
        blocosInterface.push("- Otimização de Cores (Daltonismo): Ativo");
    }

    const btnAudio = document.getElementById('botao-audio');
    const avisoAudio = document.getElementById('aviso-audio');
    if ((avisoAudio && !avisoAudio.classList.contains('hidden')) || (btnAudio && btnAudio.classList.contains('ativo')) || (btnAudio && btnAudio.title.toLowerCase().includes('desativar')) || (btnAudio && btnAudio.textContent.toLowerCase().includes('parar'))) {
        blocosInterface.push("- Reprodutor de Voz de Apoio: Ativo");
    }

    const listaCandidaturas = minhasCandidaturas.map(c => `${c.cargo} (${c.empresa}): ${c.status}`);

    let dadosEscritos = `===================================================\n` +
                        `RELATÓRIO ASSISTIVO COMPLETO - PORTAL TRAMPOLIM\n` +
                        `===================================================\n` +
                        `Data de Emissão: ${new Date().toLocaleDateString('pt-PT')} às ${new Date().toLocaleTimeString('pt-PT')}\n\n` +
                        `[DADOS DO CANDIDATO]:\n` +
                        `- Nome de Usuário: ${estadoApp.nomeUsuario || "Não informado"}\n` +
                        `- Telefone:        ${estadoApp.telefoneUsuario || "Não informado"}\n` +
                        `- Sexo / Gênero:   ${estadoApp.sexoUsuario || "Não informado"}\n\n` +
                        `[CONDIÇÕES DE ACESSIBILIDADE SELECIONADAS]:\n` +
                        `${listaRequisitos.length > 0 ? listaRequisitos.map(req => `- [X] ${req}`).join('\n') : '- Nenhuma preferência ativa selecionada.'}\n` +
                        `- Documento de Laudo Anexado: ${nomeLaudoMedico}\n\n`;

    if (blocosInterface.length > 0) {
        dadosEscritos += `[PREFERÊNCIAS DE INTERFACE VISUAL & ACESSIBILIDADE]:\n` + blocosInterface.join('\n') + `\n\n`;
    }

    dadosEscritos += `[HISTÓRICO DE CANDIDATURAS (Vagas Escolhidas)]:\n` +
                     `${listaCandidaturas.length > 0 ? listaCandidaturas.map(vaga => `- ${vaga}`).join('\n') : '- Nenhuma candidatura realizada.'}\n` +
                     `===================================================`;

    const arquivoBlob = new Blob([dadosEscritos], { type: "text/plain" });
    const linkDownload = document.createElement('a');
    linkDownload.href = URL.createObjectURL(arquivoBlob);
    linkDownload.download = tituloFicheiro;
    document.body.appendChild(linkDownload);
    linkDownload.click();
    document.body.removeChild(linkDownload);
}

function mostrarNomeDoArquivo() {
    const input = document.getElementById('upload-comprovante');
    const textoNome = document.getElementById('nome-arquivo-selecionado');

    if (input && textoNome && input.files && input.files.length > 0) {
        textoNome.textContent = "📄 " + input.files[0].name;
        textoNome.style.color = "#007bff"; 
    } else if (textoNome) {
        textoNome.textContent = "Nenhum arquivo selecionado";
        textoNome.style.color = ""; 
    }
}

// Volta para a página inicial (só quando ainda não há usuário conectado)
function irParaInicio() {
    if (!estadoApp.usuarioConectado) mudarParaTela('landing');
}

// Atualiza os números da aba Início e a lista da aba Candidaturas
function atualizarResumo() {
    const cursos = window.listaCursosGlobal || [];
    texto('inicio-nome', estadoApp.nomeUsuario || 'candidato');
    texto('resumo-vagas', (window.listaVagasGlobal || []).length);
    texto('resumo-candidaturas', estadoApp.candidaturasEfetuadas.length);
    texto('resumo-cursos', cursos.filter(c => estadoApp.cursosConcluidos.includes(String(c.id))).length);

    const lista = document.getElementById('container-candidaturas');
    if (!minhasCandidaturas.length) {
        lista.innerHTML = `<p class="vazio-aba">Você ainda não se candidatou a nenhuma vaga. <button class="btn-convidado-link" onclick="mudarParaAba('vagas')">Ver vagas</button></p>`;
        return;
    }
    lista.innerHTML = minhasCandidaturas.map(v => `
        <div class="card-vaga">
            <div class="vaga-conteudo">
                <span class="vaga-empresa">${esc(v.empresa)}</span>
                <h3 class="vaga-titulo">${esc(v.cargo)}</h3>
                <p class="vaga-info">📍 ${esc(v.local)} | Salário: ${esc(v.salario || 'Não informado')}</p>
                <span class="card-tag">${esc(v.status)}</span>
            </div>
            <div class="vaga-botoes-container">
                ${v.status === 'Aprovado(a)' ? `<button data-id="${esc(v.id)}" onclick="irParaConversa('cand', this.dataset.id)" class="botao botao-principal btn-candidatar-vaga">💬 Conversar com a empresa</button>` : ''}
                <button data-id="${esc(v.id)}" onclick="retirarCandidatura(this.dataset.id)" class="botao botao-secundario btn-candidatar-vaga">Retirar candidatura</button>
            </div>
        </div>`).join('');
}

// Candidato desiste de uma vaga (apaga a candidatura e a conversa dela)
async function retirarCandidatura(id) {
    if (!confirm('Retirar esta candidatura? A conversa com a empresa, se houver, também será apagada.')) return;
    try {
        await api('/candidaturas/' + encodeURIComponent(id), { metodo: 'DELETE' });
        if (chat.cand.id === id) resetarChat('cand');
        avisarTopo('Candidatura retirada.');
        await carregarCandidaturas();
    } catch (erro) { tratarErro(erro); }
}

// Candidato edita nome, telefone e cidade
function salvarConta(event) {
    event.preventDefault();
    texto('msg-conta', '');
    comBotaoTravado(event.target, async () => {
        const u = (await api('/conta', { metodo: 'PUT', corpo: { nome: valor('conta-nome'), telefone: valor('conta-telefone'), cidade: valor('conta-cidade') } })).usuario;
        Object.assign(estadoApp, { nomeUsuario: u.nome, telefoneUsuario: u.telefone });
        mostrarNomeUsuario(u.nome);
        atualizarResumo();
        texto('msg-conta', 'Dados salvos.');
    });
}

async function excluirContaCandidato() {
    const senha = document.getElementById('conta-excluir-senha').value;
    if (!senha) { avisarTopo('Digite a sua senha para confirmar.'); return; }
    if (!confirm('Excluir a sua conta para sempre? Isso apaga cadastro, candidaturas e conversas.')) return;
    try {
        await api('/conta', { metodo: 'DELETE', corpo: { senha } });
        fazerLogout();
        avisarTopo('Conta excluída.');
    } catch (erro) { tratarErro(erro); }
}

// ===== Aulas: usadas só se o servidor não responder =====
const CURSOS_DEMO = [
 {id:'curso-01',titulo:'Como destacar-se na entrevista inclusiva',palestrante:'Camila Lima (Líder de Talentos)',legenda:'Legenda: "...explique calmamente as suas rotinas produtivas e os recursos de acessibilidade que melhor apoiam o seu desempenho..."',concluido:'false'},
 {id:'curso-02',titulo:'Entender a Lei de Cotas',palestrante:'Dr. João Rocha (Advogado do Trabalho)',legenda:'Legenda: "...a legislação garante uma percentagem equilibrada de contratações de profissionais inclusivos nas grandes empresas..."',concluido:'false'},
 {id:'curso-03',titulo:'Monte um currículo acessível e objetivo',palestrante:'Renata Alves (Consultora de Carreira)',legenda:'Legenda: "...destaque o que você sabe fazer e informe, com clareza, as adaptações que ajudam você a render melhor..."',concluido:'false'},
 {id:'curso-04',titulo:'Tecnologias assistivas no dia a dia do trabalho',palestrante:'Pedro Santana (Especialista em Acessibilidade)',legenda:'Legenda: "...leitores de tela, transcrição em tempo real e teclados adaptados mudam a rotina de quem trabalha..."',concluido:'false'}
];

// ===== Tema claro / escuro =====
function aplicarTema(tema) {
    document.documentElement.dataset.tema = tema;
    const b = document.getElementById('btn-tema');
    if (b) { b.textContent = tema === 'escuro' ? '☀️' : '🌙'; b.setAttribute('aria-pressed', String(tema === 'escuro')); }
}
function alternarTema() {
    const novo = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
    aplicarTema(novo);
    try { localStorage.setItem('trampolim-tema', novo); } catch (e) {}
}
(function () {
    let tema = 'claro';
    try { tema = localStorage.getItem('trampolim-tema') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro'); } catch (e) {}
    aplicarTema(tema);
})();

// ===== Perfil assistivo =====
const NEC_PERFIL = {'filtro-rampa':'Mobilidade','filtro-homeoffice':'Home office','filtro-libras':'Libras','filtro-neurodiversidade':'Neurodiversidade','filtro-visual':'Visual','filtro-auditiva':'Auditiva'};

async function salvarPerfilCandidato() {
    const necessidades = Object.entries(NEC_PERFIL).filter(([id]) => document.getElementById(id).checked).map(([, n]) => n);
    const arquivo = document.getElementById('upload-comprovante').files[0];
    try {
        await api('/perfil', { metodo: 'PUT', corpo: { necessidades, laudo: arquivo?.name || '' } });
        avisarTopo('Requisitos salvos no banco de dados.');
        mudarParaTela('vagas');
    } catch (erro) { tratarErro(erro); }
}

// ===== Área da empresa =====
const STATUS_CAND = ['Em análise', 'Entrevista marcada', 'Aprovado(a)', 'Não seguiu'];
const estadoEmpresa = { nome:'', cnpj:'', email:'', telefone:'', cidade:'', acessibilidade:[], vagas:[], candidaturas:[], candidatos:[] };

function fazerCadastroEmpresa(event) {
    event.preventDefault();
    comBotaoTravado(event.target, async () => {
        const r = await api('/empresas', { metodo: 'POST', corpo: {
            nome: valor('emp-nome'), cnpj: valor('emp-cnpj'), email: valor('emp-email'), telefone: valor('emp-telefone'),
            cidade: valor('emp-cidade'), senha: document.getElementById('emp-senha').value
        }});
        event.target.reset();
        guardarSessao(r.token, 'empresa');
        entrarComoEmpresa(r.empresa);
        avisarTopo('Empresa salva no banco de dados.');
    });
}

function entrarComoEmpresa(dados) {
    estadoApp.usuarioConectado = true;
    Object.assign(estadoEmpresa, { vagas: [], candidaturas: [], candidatos: [] }, dados);
    cancelarEdicaoVaga();
    resetarChat('emp');
    document.getElementById('emp-excluir-senha').value = '';
    texto('msg-perfil', '');
    preencherPerfilEmpresa();
    mudarParaTela('empresa');
    carregarConversas('emp');
}

function fazerLogoutEmpresa() {
    encerrarSessao();
    resetarChat('emp');
    vagaEditando = null;
    Object.assign(estadoEmpresa, { vagas: [], candidaturas: [], candidatos: [] });
    mudarParaTela('landing');
}

async function carregarPainelEmpresa() {
    if (!sessao.token || sessao.tipo !== 'empresa') return;
    const token = sessao.token;
    try {
        const r = await api('/empresa/painel');
        if (token !== sessao.token) return;
        Object.assign(estadoEmpresa, r.empresa, { vagas: r.vagas, candidaturas: r.candidaturas, candidatos: r.candidatos });
        renderEmpresa();
    } catch (erro) { tratarErro(erro); }
}

function mudarParaAbaEmpresa(aba) {
    if (aba === 'mensagens') carregarConversas('emp');
    ['geral','vagas','candidaturas','mensagens','candidatos','perfil'].forEach(a => {
        document.getElementById('aba-emp-' + a)?.classList.toggle('hidden', a !== aba);
        document.getElementById('btn-emp-' + a)?.classList.toggle('ativo', a === aba);
        document.getElementById('btn-empm-' + a)?.classList.toggle('ativo', a === aba);
    });
    renderEmpresa();
    carregarPainelEmpresa();
}

function linhaCand(c, editavel) {
    const status = editavel
        ? `<select class="input-texto sel-status" aria-label="Etapa de ${esc(c.nomeCand)}" data-id="${esc(c.id)}" onchange="mudarStatus(this.dataset.id, this.value)">${STATUS_CAND.map(s => `<option${s === c.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`
        : `<span class="card-tag">${esc(c.status)}</span>`;
    const conversar = editavel && c.status === 'Aprovado(a)'
        ? `<button data-id="${esc(c.id)}" onclick="irParaConversa('emp', this.dataset.id)" class="botao botao-principal">💬 Conversar</button>` : '';
    return `<div class="linha-emp"><div><strong>${esc(c.nomeCand)}</strong><p class="descricao-checkbox">Candidatou-se a ${esc(c.cargo)}</p></div><div class="acoes-linha">${status}${conversar}</div></div>`;
}

function renderEmpresa() {
    const e = estadoEmpresa, vagas = e.vagas, cands = e.candidaturas;
    ['emp-sidebar-nome','emp-mobile-nome','emp-titulo-nome'].forEach(id => texto(id, e.nome || 'Empresa'));
    texto('emp-r-abertas', vagas.filter(v => v.status === 'Aberta').length);
    texto('emp-r-recebidas', cands.length);
    texto('emp-r-avancadas', cands.filter(c => c.status === 'Entrevista marcada' || c.status === 'Aprovado(a)').length);
    texto('emp-r-candidatos', e.candidatos.length);
    document.getElementById('emp-recentes').innerHTML = cands.slice(0, 3).map(c => linhaCand(c, false)).join('') || '<p class="vazio-aba">Nenhuma candidatura ainda.</p>';
    document.getElementById('emp-lista-vagas').innerHTML = vagas.map(v => {
        const tags = Array.isArray(v.tags) ? v.tags : String(v.tags || '').split(',').filter(t => t.trim());
        return `
        <div class="card-vaga"><div class="vaga-conteudo">
            <span class="vaga-empresa">${esc(v.status)}</span><h3 class="vaga-titulo">${esc(v.cargo)}</h3>
            <p class="vaga-info">📍 ${esc(v.local)} | Salário: ${esc(v.salario || 'Não informado')}</p>
            <div>${tags.map(t => `<span class="card-tag">${esc(t.trim())}</span>`).join('')}</div></div>
            <div class="vaga-botoes-container">
                <button data-id="${esc(v.id)}" onclick="alternarVaga(this.dataset.id)" class="botao botao-secundario btn-candidatar-vaga">${v.status === 'Aberta' ? 'Encerrar vaga' : 'Reabrir vaga'}</button>
                <button data-id="${esc(v.id)}" onclick="editarVaga(this.dataset.id)" class="botao botao-secundario">Editar</button>
                <button data-id="${esc(v.id)}" onclick="excluirVaga(this.dataset.id)" class="botao botao-perigo">Excluir</button>
            </div></div>`;
    }).join('') || '<p class="vazio-aba">Você ainda não publicou vagas. Use o formulário acima.</p>';
    document.getElementById('emp-lista-candidaturas').innerHTML = cands.map(c => linhaCand(c, true)).join('') || '<p class="vazio-aba">Nenhuma candidatura ainda. Elas aparecem aqui quando alguém se candidata às suas vagas.</p>';
    renderCandidatos();
}

function renderCandidatos() {
    const q = valor('filtro-cand-texto').toLowerCase(), nec = valor('filtro-cand-nec');
    const achados = estadoEmpresa.candidatos.filter(c => (!q || (c.nome + ' ' + c.cidade).toLowerCase().includes(q)) && (!nec || c.nec.includes(nec)));
    document.getElementById('emp-lista-candidatos').innerHTML = achados.map(c => `
        <div class="card-vaga"><div class="vaga-conteudo"><h3 class="vaga-titulo">${esc(c.nome)}</h3>
            <p class="vaga-info">📍 ${esc(c.cidade || 'Cidade não informada')}${c.laudo ? ' | Laudo informado ✓' : ''}</p>
            <div>${c.nec.length ? c.nec.map(n => `<span class="card-tag">${esc(n)}</span>`).join('') : '<span class="card-tag">Perfil assistivo não preenchido</span>'}</div></div></div>`).join('')
        || '<p class="vazio-aba">Nenhum candidato encontrado.</p>';
}

async function mudarStatus(id, novo) {
    const c = estadoEmpresa.candidaturas.find(x => x.id === id);
    if (!c) return;
    try {
        await api('/empresa/candidaturas/' + encodeURIComponent(id), { metodo: 'PATCH', corpo: { status: novo } });
        c.status = novo;
        avisarTopo(novo === 'Aprovado(a)' ? 'Candidato aprovado! A conversa foi aberta na aba Mensagens.' : 'Etapa atualizada.');
    } catch (erro) { tratarErro(erro); }
    renderEmpresa();
}

async function alternarVaga(id) {
    const v = estadoEmpresa.vagas.find(x => x.id === id);
    if (!v) return;
    const status = v.status === 'Aberta' ? 'Encerrada' : 'Aberta';
    try {
        await api('/empresa/vagas/' + encodeURIComponent(id), { metodo: 'PATCH', corpo: { status } });
        v.status = status;
    } catch (erro) { tratarErro(erro); }
    renderEmpresa();
}

function publicarVaga(event) {
    event.preventDefault();
    texto('msg-vaga', '');
    const vaga = { cargo: valor('vaga-cargo'), local: valor('vaga-local'), salario: valor('vaga-salario'), descricao: valor('vaga-descricao'),
        tags: [...document.querySelectorAll('.vaga-tag:checked')].map(c => c.value) };
    comBotaoTravado(event.target, async () => {
        if (vagaEditando) {
            const salva = (await api('/empresa/vagas/' + encodeURIComponent(vagaEditando), { metodo: 'PUT', corpo: vaga })).vaga;
            const i = estadoEmpresa.vagas.findIndex(x => x.id === vagaEditando);
            if (i >= 0) estadoEmpresa.vagas[i] = salva;
            cancelarEdicaoVaga();
            texto('msg-vaga', 'Vaga atualizada.');
        } else {
            const nova = (await api('/empresa/vagas', { metodo: 'POST', corpo: vaga })).vaga;
            estadoEmpresa.vagas.unshift(nova);
            event.target.reset();
            texto('msg-vaga', 'Vaga publicada e salva no banco de dados.');
        }
        renderEmpresa();
    });
}

// Edição de vaga: reaproveita o formulário de publicar
let vagaEditando = null;
function editarVaga(id) {
    const v = estadoEmpresa.vagas.find(x => x.id === id);
    if (!v) return;
    vagaEditando = id;
    const tags = (Array.isArray(v.tags) ? v.tags : String(v.tags || '').split(',')).map(t => t.trim());
    [['vaga-cargo', v.cargo], ['vaga-local', v.local], ['vaga-salario', v.salario || ''], ['vaga-descricao', v.descricao]]
        .forEach(([campo, val]) => { document.getElementById(campo).value = val || ''; });
    document.querySelectorAll('.vaga-tag').forEach(c => { c.checked = tags.includes(c.value); });
    document.getElementById('btn-publicar-vaga').textContent = 'Salvar alterações';
    document.getElementById('btn-cancelar-vaga').classList.remove('hidden');
    texto('msg-vaga', 'Editando a vaga "' + v.cargo + '".');
    document.getElementById('form-vaga').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function cancelarEdicaoVaga() {
    vagaEditando = null;
    document.getElementById('form-vaga').reset();
    document.getElementById('btn-publicar-vaga').textContent = 'Publicar vaga';
    document.getElementById('btn-cancelar-vaga').classList.add('hidden');
    texto('msg-vaga', '');
}

async function excluirVaga(id) {
    const v = estadoEmpresa.vagas.find(x => x.id === id);
    if (!v || !confirm(`Excluir a vaga "${v.cargo}"? As candidaturas e conversas dela também serão apagadas.`)) return;
    try {
        await api('/empresa/vagas/' + encodeURIComponent(id), { metodo: 'DELETE' });
        if (vagaEditando === id) cancelarEdicaoVaga();
        avisarTopo('Vaga excluída.');
        await carregarPainelEmpresa();
    } catch (erro) { tratarErro(erro); }
}

async function excluirContaEmpresa() {
    const senha = document.getElementById('emp-excluir-senha').value;
    if (!senha) { avisarTopo('Digite a sua senha para confirmar.'); return; }
    if (!confirm('Excluir a conta da empresa para sempre? Isso apaga vagas, candidaturas e conversas.')) return;
    try {
        await api('/empresa/conta', { metodo: 'DELETE', corpo: { senha } });
        document.getElementById('emp-excluir-senha').value = '';
        fazerLogoutEmpresa();
        avisarTopo('Conta da empresa excluída.');
    } catch (erro) { tratarErro(erro); }
}

function preencherPerfilEmpresa() {
    const e = estadoEmpresa;
    [['pe-nome','nome'],['pe-cnpj','cnpj'],['pe-email','email'],['pe-telefone','telefone'],['pe-cidade','cidade']].forEach(([id, k]) => { const el = document.getElementById(id); if (el) el.value = e[k] || ''; });
    document.querySelectorAll('.pe-acess').forEach(c => { c.checked = e.acessibilidade.includes(c.value); });
}

function salvarPerfilEmpresa(event) {
    event.preventDefault();
    const dados = { nome: valor('pe-nome'), cnpj: valor('pe-cnpj'), email: valor('pe-email'), telefone: valor('pe-telefone'), cidade: valor('pe-cidade'),
        acessibilidade: [...document.querySelectorAll('.pe-acess:checked')].map(c => c.value) };
    texto('msg-perfil', '');
    comBotaoTravado(event.target, async () => {
        const salvo = (await api('/empresa/perfil', { metodo: 'PUT', corpo: dados })).empresa;
        Object.assign(estadoEmpresa, salvo);
        texto('msg-perfil', 'Perfil salvo no banco de dados.');
        renderEmpresa();
    });
}

// ===== Tela "Entrar" =====
async function fazerEntrar(event) {
    event.preventDefault();
    const erroEl = document.getElementById('erro-entrar');
    const tipo = document.querySelector('input[name="tipo-entrar"]:checked')?.value || 'candidato';
    erroEl.textContent = '';
    const botao = event.target.querySelector('[type="submit"]');
    botao.disabled = true;
    botao.textContent = 'Entrando...';
    try {
        const r = await api('/login', { metodo: 'POST', corpo: { tipo, identificador: valor('entrar-id'), senha: document.getElementById('entrar-senha').value } });
        event.target.reset();
        guardarSessao(r.token, tipo);
        if (tipo === 'empresa') entrarComoEmpresa(r.empresa);
        else entrarComoCandidato(r.usuario);
    } catch (erro) {
        erroEl.textContent = erro.message;
    } finally {
        botao.disabled = false;
        botao.textContent = 'Entrar';
    }
}

// ===== Mensagens (empresa <-> candidato aprovado) =====
// p = 'cand' (painel do candidato) ou 'emp' (painel da empresa)
const chat = { cand: { id: null, marca: '' }, emp: { id: null, marca: '' } };
const idsBadge = { cand: ['badge-cand', 'badge-cand-m'], emp: ['badge-emp', 'badge-emp-m'] };
const hora = d => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function atualizarBadge(p, total) {
    idsBadge[p].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = total > 9 ? '9+' : String(total);
        el.classList.toggle('hidden', !total);
    });
}

function resetarChat(p) {
    chat[p] = { id: null, marca: '' };
    document.getElementById(p + '-chat')?.classList.add('hidden');
    document.getElementById(p + '-chat-vazio')?.classList.remove('hidden');
    document.getElementById(p + '-layout')?.removeAttribute('data-aberto');
    const lista = document.getElementById(p + '-conversas');
    if (lista) lista.innerHTML = '';
    atualizarBadge(p, 0);
}

async function carregarConversas(p) {
    if (!sessao.token || sessao.tipo !== (p === 'emp' ? 'empresa' : 'candidato')) return;
    const token = sessao.token;
    try {
        const lista = await api('/conversas');
        if (token !== sessao.token) return;
        atualizarBadge(p, lista.reduce((s, c) => s + c.nao_lidas, 0));
        const el = document.getElementById(p + '-conversas');
        el.innerHTML = lista.map(c => `
            <button type="button" data-id="${esc(c.id)}" onclick="abrirConversa('${p}', this.dataset.id)" class="chat-item${chat[p].id === c.id ? ' ativo' : ''}">
                <span class="chat-item-nome">${esc(c.outro)}${c.nao_lidas ? ` <span class="badge-msg">${c.nao_lidas}</span>` : ''}</span>
                <span class="chat-item-vaga">${esc(c.cargo)}</span>
                <span class="chat-item-ultima">${esc(c.ultima || 'Conversa aberta. Diga olá!')}</span>
            </button>`).join('')
            || `<p class="vazio-aba">Nenhuma conversa ainda. ${p === 'emp' ? 'Aprove uma candidatura para abrir a conversa.' : 'Quando uma empresa aprovar a sua candidatura, ela aparece aqui.'}</p>`;
    } catch (erro) { if (erro.status === 401) tratarErro(erro); }
}

function abrirConversa(p, id) {
    chat[p] = { id, marca: '' };
    document.getElementById(p + '-chat-vazio').classList.add('hidden');
    document.getElementById(p + '-chat').classList.remove('hidden');
    document.getElementById(p + '-layout').setAttribute('data-aberto', 'sim');
    atualizarChat(p, true);
}

function fecharChat(p) {
    chat[p] = { id: null, marca: '' };
    document.getElementById(p + '-chat').classList.add('hidden');
    document.getElementById(p + '-chat-vazio').classList.remove('hidden');
    document.getElementById(p + '-layout').removeAttribute('data-aberto');
    carregarConversas(p);
}

// Atalho dos botões "Conversar": troca de aba e abre a conversa
function irParaConversa(p, id) {
    if (p === 'emp') mudarParaAbaEmpresa('mensagens'); else mudarParaAba('mensagens');
    abrirConversa(p, id);
}

async function atualizarChat(p, rolar) {
    const id = chat[p].id;
    if (!id || !sessao.token) return;
    try {
        const r = await api('/mensagens/' + encodeURIComponent(id));
        if (chat[p].id !== id) return;                       // trocou de conversa no meio do caminho
        const ultima = r.mensagens.length ? r.mensagens[r.mensagens.length - 1].id : 0;
        const marca = `${r.mensagens.length}:${ultima}:${r.pode_enviar}`;
        texto(p + '-chat-titulo', r.outro);
        texto(p + '-chat-sub', 'Vaga: ' + r.cargo);
        const form = document.getElementById(p + '-chat-form'), aviso = document.getElementById(p + '-chat-aviso');
        form.classList.toggle('hidden', !r.pode_enviar);
        aviso.classList.toggle('hidden', r.pode_enviar);
        aviso.textContent = 'Esta candidatura não está mais como Aprovado(a), então a conversa ficou só para leitura.';
        if (marca !== chat[p].marca) {
            chat[p].marca = marca;
            const caixa = document.getElementById(p + '-chat-msgs');
            const noFim = caixa.scrollHeight - caixa.scrollTop - caixa.clientHeight < 80;
            caixa.innerHTML = r.mensagens.map(m => `
                <div class="msg ${m.minha ? 'msg-minha' : 'msg-outra'}">
                    <p>${esc(m.texto)}</p><span class="msg-hora">${esc(hora(m.criado_em))}</span>
                </div>`).join('') || '<p class="descricao-checkbox">Nenhuma mensagem ainda. Escreva a primeira.</p>';
            if (rolar || noFim) caixa.scrollTop = caixa.scrollHeight;
            carregarConversas(p);
        }
    } catch (erro) {
        if (erro.status === 404) { avisarTopo('Esta conversa não existe mais.'); fecharChat(p); }
        else if (erro.status === 401) tratarErro(erro);
    }
}

async function enviarMensagem(event, p) {
    event.preventDefault();
    const campo = document.getElementById(p + '-chat-texto');
    const txtMsg = campo.value.trim();
    const id = chat[p].id;
    const botao = event.target.querySelector('[type="submit"]');
    if (!txtMsg || !id || botao.disabled) return;
    botao.disabled = true;
    try {
        await api('/mensagens/' + encodeURIComponent(id), { metodo: 'POST', corpo: { texto: txtMsg } });
        campo.value = '';
        chat[p].marca = '';
        await atualizarChat(p, true);
    } catch (erro) { tratarErro(erro); }
    finally { botao.disabled = false; campo.focus(); }
}

// Atualiza as listas sozinho, para empresa e candidato verem as novidades um do outro
setInterval(() => {
    if (!sessao.token || document.hidden) return;
    if (document.activeElement?.tagName === 'SELECT') return;   // não fecha uma lista aberta
    if (sessao.tipo === 'empresa') { carregarPainelEmpresa(); carregarConversas('emp'); }
    else { carregarVagasDoBanco(); carregarCandidaturas(); carregarConversas('cand'); }
}, 10000);

// Com uma conversa aberta, busca mensagens novas a cada 4 segundos
setInterval(() => {
    if (!sessao.token || document.hidden) return;
    const p = sessao.tipo === 'empresa' ? 'emp' : 'cand';
    if (chat[p].id) atualizarChat(p, false);
}, 4000);

// Aviso rápido no topo da tela (não bloqueia o uso do site)
function avisarTopo(mensagem) {
    let el = document.getElementById('aviso-topo');
    if (!el) {
        el = document.createElement('div');
        el.id = 'aviso-topo';
        el.setAttribute('role', 'status');
        document.body.appendChild(el);
    }
    el.textContent = mensagem;
    el.classList.add('visivel');
    clearTimeout(avisarTopo._t);
    avisarTopo._t = setTimeout(() => el.classList.remove('visivel'), 6000);
}

// ===== Início =====
mudarParaTela('landing');
api('/health').catch(() => {});   // acorda o servidor assim que o site abre

// Recarregar a página (F5) mantém a conta conectada
(async function restaurarSessao() {
    let salva = null;
    try { salva = JSON.parse(sessionStorage.getItem('trampolim-sessao')); } catch (e) {}
    if (!salva?.token) return;
    Object.assign(sessao, salva);
    try {
        if (salva.tipo === 'empresa') entrarComoEmpresa((await api('/empresa/painel')).empresa);
        else entrarComoCandidato((await api('/eu')).usuario);
    } catch (erro) { tratarErro(erro); }
})();
