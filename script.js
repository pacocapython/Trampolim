// URL base apontando para o prefixo /api do server.js
const API_URL = 'https://trampolim.onrender.com/api';
// Configuração do cliente Supabase no Frontend
const SUPABASE_URL = 'https://pwuaaxmmaoyakiqgnzza.supabase.co';
const SUPABASE_KEY = 'sb_publishable_AFazj2ajsy0P-h8Rc1_5eg_I0LXT_Lb'; // Use a sua Publishable/Anon Key aqui

const supabaseClient = window.supabase.createClient('https://pwuaaxmmaoyakiqgnzza.supabase.co', 'sb_publishable_AFazj2ajsy0P-h8Rc1_5eg_I0LXT_Lb');
// Estado do app e da conexão com o banco de dados
const estadoApp = {
    usuarioConectado: false,
    tamanhoFonteAmpliado: false,
    fonteDislexiaAtiva: false,
    leitorAudioLigado: false,
    candidaturasEfetuadas: [],
    nomeUsuario: "",
    telefoneUsuario: "",
    sexoUsuario: "",
    email_cpfUsuario:"",
    senhaUsuario: "",
};

// Buscando cursos do Supabase via Backend com verificação de segurança
// Buscando cursos do Supabase diretamente do frontend
async function carregarCursosDoBanco() {
    try {
        const { data: cursosDoBanco, error } = await supabaseClient
            .from('cursos')
            .select('*');

        if (error) throw error;

        console.log("Cursos vindos do Supabase:", cursosDoBanco);

        if (Array.isArray(cursosDoBanco) && cursosDoBanco.length > 0) {
            carregarCursos(cursosDoBanco); 
        } else {
            console.warn("Nenhum curso retornado:", cursosDoBanco);
            carregarCursos([]);
        }

    } catch (erro) {
        console.error("Erro ao puxar os cursos:", erro);
        carregarCursos([]);
    }
}
// Buscando vagas do Supabase via Backend com verificação de segurança
// Buscando vagas do Supabase diretamente do frontend
async function carregarVagasDoBanco() {
    try {
        const { data: vagasDoBanco, error } = await supabaseClient
            .from('vagas')
            .select('*');

        if (error) throw error;

        console.log("VAGAS DO BANCO:", vagasDoBanco);

        if (Array.isArray(vagasDoBanco) && vagasDoBanco.length > 0) {
            window.listaVagasGlobal = vagasDoBanco;
            carregarVagas(vagasDoBanco);            
        } else {
            console.warn("Nenhuma vaga retornada:", vagasDoBanco);
            carregarVagas([]);
        }

    } catch (erro) {
        console.error("Erro ao puxar as vagas:", erro);
        carregarVagas([]);
    }
}

// Sistema de navegação entre telas
function mudarParaTela(nomeTela) {
    document.getElementById('tela-login').classList.add('hidden');
    document.getElementById('tela-onboarding').classList.add('hidden');
    document.getElementById('painel-dashboard').classList.add('hidden'); 

    if (nomeTela === 'login') {
        document.getElementById('tela-login').classList.remove('hidden');
    } else if (nomeTela === 'onboarding') {
        document.getElementById('tela-onboarding').classList.remove('hidden');
    } else if (nomeTela === 'vagas') {
        document.getElementById('painel-dashboard').classList.remove('hidden');
        mudarParaAba('vagas');
    }
}

// Sistema de navegação entre abas
function mudarParaAba(nomeAba) {
    const abas = ['vagas', 'perfil', 'cursos', 'ajustes'];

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

// Área de cadastro/login integrada com a rota /api/cadastro do server.js
function fazerLogin(event) {
    if (event) event.preventDefault();

    const nomeDigitado = document.getElementById('campo-nome')?.value.trim() || "Candidato";
    const telefoneDigitado = document.getElementById('campo-numero')?.value.trim() || "Não informado"; 
    const sexoSelecionado = document.getElementById('login-sexo')?.value || "Não Informado";
    const emailCpfDigitado = document.getElementById('campo-email')?.value.trim() || ""; 
    const senhaDigitada = document.getElementById('campo-senha')?.value || "";

    let sexoFinal = sexoSelecionado;
    if (sexoSelecionado === "Outro") {
        const textoOutro = document.getElementById('campo-sexo')?.value.trim();
        if (textoOutro) {
            sexoFinal = `Outro (${textoOutro})`;
        }
    }

    // Atualiza o estado da aplicação
    estadoApp.usuarioConectado = true;
    estadoApp.nomeUsuario = nomeDigitado;
    estadoApp.telefoneUsuario = telefoneDigitado; 
    estadoApp.sexoUsuario = sexoFinal;
    estadoApp.email_cpfUsuario = emailCpfDigitado; 
    estadoApp.senhaUsuario = senhaDigitada;        

    // Atualiza nomes no painel do usuário
    const sidebarNome = document.getElementById('sidebar-nome');
    if (sidebarNome) sidebarNome.textContent = nomeDigitado;
    const mobileNome = document.getElementById('mobile-nome');
    if (mobileNome) mobileNome.textContent = nomeDigitado;

    // Carrega os dados das outras rotas
    carregarVagasDoBanco();
    carregarCursosDoBanco();

    // Monta o payload exatamente com as chaves que o req.body do server.js aceita
    const dadosParaEnviar = {
        nome: estadoApp.nomeUsuario,  
        telefone: estadoApp.telefoneUsuario,
        genero: estadoApp.sexoUsuario,
        email: estadoApp.email_cpfUsuario.includes('@') ? estadoApp.email_cpfUsuario : null,
        cpf: !estadoApp.email_cpfUsuario.includes('@') ? estadoApp.email_cpfUsuario : null,
        senha: estadoApp.senhaUsuario,
        perfil_assistivo: null
    };

    console.log("DADOS ENVIADOS PARA A API:", dadosParaEnviar);

    fetch(`${API_URL}/cadastro`, { 
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(dadosParaEnviar)
    })
    .then(resposta => resposta.json())
    .then(dados => {
        console.log("Resposta do servidor:", dados);
        if (dados.sucesso) {
            mudarParaTela('onboarding');
        } else {
            alert(dados.erro || "Erro ao efetuar cadastro.");
        }
    })
    .catch(erro => {
        console.error("Erro ao enviar dados para o servidor:", erro);
    });
}

function fazerLogout() {
    estadoApp.usuarioConectado = false;
    estadoApp.nomeUsuario = "";
    estadoApp.telefoneUsuario = "";
    estadoApp.sexoUsuario = ""; 
    
    const containerVagas = document.getElementById('container-vagas');
    const containerCursos = document.getElementById('container-cursos');
    if (containerVagas) containerVagas.innerHTML = '';
    if (containerCursos) containerCursos.innerHTML = '';

    const sidebarNome = document.getElementById('sidebar-nome');
    if (sidebarNome) sidebarNome.textContent = "Utilizador";
    
    const mobileNome = document.getElementById('mobile-nome');
    if (mobileNome) mobileNome.textContent = "Utilizador";

    if (document.getElementById('campo-nome')) document.getElementById('campo-nome').value = '';
    if (document.getElementById('campo-numero')) document.getElementById('campo-numero').value = '';
    if (document.getElementById('campo-sexo')) document.getElementById('campo-sexo').value = '';
    if (document.getElementById('login-sexo')) {
        document.getElementById('login-sexo').value = '';
        verificarGenero(); 
    }

    mudarParaTela('login');
}

function pularLoginParaTestes() {
    estadoApp.usuarioConectado = true;
    estadoApp.nomeUsuario = "Convidado de Teste";
    estadoApp.telefoneUsuario = "999999999";
    estadoApp.sexoUsuario = "Não Informado";
    estadoApp.email_cpfUsuario = "teste@convidado.com";
    estadoApp.senhaUsuario = "123456";

    const sidebarNome = document.getElementById('sidebar-nome');
    if (sidebarNome) sidebarNome.textContent = "Convidado de Teste";
    
    const mobileNome = document.getElementById('mobile-nome');
    if (mobileNome) mobileNome.textContent = "Convidado de Teste";

    carregarVagasDoBanco();
    carregarCursosDoBanco();

    mudarParaTela('onboarding'); 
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

function carregarVagas(listaDeVagas) {
    const container = document.getElementById('container-vagas');
    if (!container) return;
    container.innerHTML = "";   

    if (!Array.isArray(listaDeVagas) || listaDeVagas.length === 0) {
        container.innerHTML = `<p style="color: white; padding: 20px;">Nenhuma vaga encontrada no momento.</p>`;
        return;
    }

    listaDeVagas.forEach(vaga => {
        let tagsHTML = "";
        const tags = Array.isArray(vaga.tags) ? vaga.tags : (vaga.tags ? vaga.tags.split(',') : []);
        tags.forEach(tag => {
            if(tag.trim()) {
                tagsHTML += `<span class="card-tag">${tag.trim()}</span>`;
            }
        });

        const jaCandidatado = estadoApp.candidaturasEfetuadas.includes(vaga.id);
        const classeBotao = jaCandidatado ? "botao-secundario" : "botao-principal";
        const textoBotao = jaCandidatado ? "Candidatado ✓" : "Candidatar-se";

        const idVaga = vaga.id || "Não informado";
        const cargoVaga = vaga.cargo || "Vaga Sem Título";
        const empresaVaga = vaga.empresa || "Empresa Não Informada";
        const localVaga = vaga.local || "Não especificado";
        const salarioVaga = vaga.salario || "Não informado";
        const descricaoVaga = vaga.descricao || "Sem descrição disponível.";

        const cardHtml = `
            <div class="card-vaga">
                <div class="vaga-conteudo">
                    <span class="vaga-empresa">${empresaVaga}</span>
                    <h3 class="vaga-titulo">${cargoVaga}</h3>
                    <p class="vaga-info">📍 ${localVaga} | Salário: ${salarioVaga}</p>
                    <div>${tagsHTML}</div>
                    <p class="vaga-descricao">${descricaoVaga}</p>
                </div>
                <div class="vaga-botoes-container">
                    <button onclick="ouvirAudioVaga('${cargoVaga}', '${empresaVaga}')" class="botao botao-secundario btn-audio-vaga" title="Ouvir descrição por áudio">🔊</button>
                    <button onclick="enviarInscricao('${idVaga}')" ${jaCandidatado ? 'disabled' : ''} class="botao ${classeBotao} btn-candidatar-vaga">${textoBotao}</button>
                </div>
            </div>
        `;
        container.innerHTML += cardHtml;
    });
}

function carregarCursos(listaDeCursos) {
    const container = document.getElementById('container-cursos');
    if (!container) return;
    container.innerHTML = "";

    if (!Array.isArray(listaDeCursos) || listaDeCursos.length === 0) {
        container.innerHTML = `<p style="color: white; padding: 20px;">Nenhum curso encontrado no momento.</p>`;
        return;
    }

    window.listaCursosGlobal = listaDeCursos;

    listaDeCursos.forEach(curso => {
        const estaConcluido = curso.concluido === true || curso.concluido === 'true';
        const statusTexto = estaConcluido ? "Assistido ✓" : "Não assistido";
        const larguraProgresso = estaConcluido ? "100%" : "30%";
        
        const textoLegenda = curso.legenda || "Sem descrição disponível";
        const tituloCurso = curso.titulo || "Curso Sem Título";
        const palestranteCurso = curso.palestrante || "Trampolim";
        const idString = String(curso.id);

        const cursoHtml = `
            <div class="card-curso">
                <div class="player-video">
                    <div class="video-overlay">
                        <button onclick="assistirVideo('${idString}')" class="botao botao-principal btn-play-video">▶</button>
                    </div>
                    <span class="video-palestrante-tag">🎤 ${palestranteCurso}</span>
                    <div class="legenda-video">
                        <p class="video-legenda-texto">${textoLegenda}</p>
                    </div>
                </div>
                <div class="curso-info-container">
                    <h4 class="curso-titulo">${tituloCurso}</h4>
                    <div class="curso-progresso-wrapper">
                        <div class="curso-progresso-textos">
                            <span>Progresso do Utilizador</span>
                            <span>${statusTexto}</span>
                        </div>
                        <div class="curso-barra-fundo">
                            <div class="curso-barra-progresso" style="width: ${larguraProgresso};"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        container.innerHTML += cursoHtml;
    });
}

function assistirVideo(idCurso) {
    if (!window.listaCursosGlobal) return;
    
    const curso = window.listaCursosGlobal.find(c => String(c.id) === String(idCurso));
    
    if (curso) {
        curso.concluido = true;
        carregarCursos(window.listaCursosGlobal);
        falarMensagemAudio(`Iniciando a aula de: ${curso.titulo}`);
    }
}

function enviarInscricao(idVaga) {
    if (!estadoApp.candidaturasEfetuadas.includes(idVaga)) {
        estadoApp.candidaturasEfetuadas.push(idVaga);
        document.getElementById('modal-sucesso').classList.remove('hidden');
        if (window.listaVagasGlobal) {
            carregarVagas(window.listaVagasGlobal);
        }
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
        btnLeitura.innerText = document.body.classList.contains('modo-leitura') ? "DESATIVAR MODO LEITURA" : "ATIVAR MODO LEITURA";
    }
}

function alternarDaltonismo() {
    document.body.classList.toggle('modo-daltonismo');
    const btn = document.getElementById('btn-daltonismo');
    if (btn) {
        btn.innerText = document.body.classList.contains('modo-daltonismo') ? "PADRÃO DO SITE" : "OTIMIZAR CORES";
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

function ouvirAudioVaga(cargo, empresa) {
    falarTextoAudio(`Anúncio da vaga de: ${cargo}, na empresa ${empresa}. Verifique as marcas de suporte físico e remotos no painel.`);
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
    let nomeLaudoMedico = "Não anexado";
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

    const listaCandidaturas = estadoApp.candidaturasEfetuadas || [];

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
                     `${listaCandidaturas.length > 0 ? listaCandidaturas.map(vaga => `- Categoria/ID: ${vaga}`).join('\n') : '- Nenhuma candidatura realizada nesta sessão.'}\n` +
                     `===================================================`;

    const arquivoBlob = new Blob([dadosEscritos], { type: "text/plain" });
    const linkDownload = document.createElement('a');
    linkDownload.href = URL.createObjectURL(arquivoBlob);
    linkDownload.download = tituloFicheiro;
    document.body.appendChild(linkDownload);
    linkDownload.click();
    document.body.removeChild(linkDownload);
}

function proximoPasso(numeroPasso) {
    for (let i = 1; i <= 3; i++) {
        const passo = document.getElementById('tutorial-passo-' + i);
        const ponto = document.getElementById('ponto-' + i);
        
        if (passo) {
            passo.classList.add('hidden');
            passo.classList.remove('passo-ativo');
        }
        if (ponto) {
            ponto.style.background = ''; 
        }
    }
    
    const passoAtual = document.getElementById('tutorial-passo-' + numeroPasso);
    const pontoAtual = document.getElementById('ponto-' + numeroPasso);
    
    if (passoAtual) {
        passoAtual.classList.remove('hidden');
        passoAtual.classList.add('passo-ativo');
    }
    if (pontoAtual) {
        pontoAtual.classList.add('ativo'); 
    }
}

function mudarParaPainel() {
    mudarParaTela('vagas');
    carregarVagasDoBanco();
    carregarCursosDoBanco(); 
}

function salvarPerfil(event) {
    if (event) event.preventDefault(); 
    console.log("Requisitos salvos com sucesso!");
    mudarParaTela('vagas'); 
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

// Inicializa a tela de login
mudarParaTela('login');
