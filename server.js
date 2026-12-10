require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const postgres = require('postgres');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// Conexão com o Supabase via Pooler (porta 6543). DATABASE_SSL=off só para banco local.
const sql = postgres(process.env.DATABASE_URL, {
    ssl: process.env.DATABASE_SSL === 'off' ? false : 'require',
    prepare: false,
    onnotice: () => {}
});

/* ===================== Preparação do banco ===================== */
// Roda sozinho quando o servidor liga. Só CRIA o que falta: nunca apaga tabela nem dado.
const colunas = {};   // tipos reais das colunas de "vagas" que já existem no Supabase

const CURSOS_EXEMPLO = [
    ['curso-01', 'Como destacar-se na entrevista inclusiva', 'Camila Lima (Líder de Talentos)', 'Legenda: "...explique calmamente as suas rotinas produtivas e os recursos de acessibilidade que melhor apoiam o seu desempenho..."'],
    ['curso-02', 'Entender a Lei de Cotas', 'Dr. João Rocha (Advogado do Trabalho)', 'Legenda: "...a legislação garante uma percentagem equilibrada de contratações de profissionais inclusivos nas grandes empresas..."'],
    ['curso-03', 'Monte um currículo acessível e objetivo', 'Renata Alves (Consultora de Carreira)', 'Legenda: "...destaque o que você sabe fazer e informe, com clareza, as adaptações que ajudam você a render melhor..."'],
    ['curso-04', 'Tecnologias assistivas no dia a dia do trabalho', 'Pedro Santana (Especialista em Acessibilidade)', 'Legenda: "...leitores de tela, transcrição em tempo real e teclados adaptados mudam a rotina de quem trabalha..."']
];

async function prepararBanco() {
    await sql.unsafe(`CREATE TABLE IF NOT EXISTS usuarios (
        id SERIAL PRIMARY KEY, nome VARCHAR(100) NOT NULL, email VARCHAR(100) UNIQUE, telefone VARCHAR(20),
        cpf VARCHAR(14) UNIQUE, senha VARCHAR(255) NOT NULL, genero VARCHAR(50), perfil_assistivo TEXT,
        laudo_arquivo VARCHAR(255), criado_em TIMESTAMPTZ DEFAULT now())`);
    for (const c of ['perfil_assistivo TEXT', 'laudo_arquivo VARCHAR(255)', 'cidade TEXT', 'cursos_concluidos TEXT'])
        await sql.unsafe(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS ${c}`);

    await sql.unsafe(`CREATE TABLE IF NOT EXISTS empresas (id SERIAL PRIMARY KEY)`);
    for (const c of ['nome TEXT', 'cnpj TEXT', 'email TEXT', 'telefone TEXT', 'cidade TEXT', 'acessibilidade TEXT', 'senha TEXT', 'criado_em TIMESTAMPTZ DEFAULT now()'])
        await sql.unsafe(`ALTER TABLE empresas ADD COLUMN IF NOT EXISTS ${c}`);
    await sql.unsafe(`CREATE UNIQUE INDEX IF NOT EXISTS empresas_email_unico ON empresas (lower(email))`);
    await sql.unsafe(`CREATE UNIQUE INDEX IF NOT EXISTS empresas_cnpj_unico ON empresas (cnpj)`);

    await sql.unsafe(`CREATE TABLE IF NOT EXISTS vagas (
        id TEXT PRIMARY KEY, cargo TEXT NOT NULL, empresa TEXT NOT NULL, local TEXT NOT NULL,
        salario TEXT, tags TEXT, descricao TEXT NOT NULL)`);
    for (const c of ['empresa_id INTEGER', "status TEXT DEFAULT 'Aberta'"])
        await sql.unsafe(`ALTER TABLE vagas ADD COLUMN IF NOT EXISTS ${c}`);

    await sql.unsafe(`CREATE TABLE IF NOT EXISTS cursos (
        id TEXT PRIMARY KEY, titulo TEXT NOT NULL, palestrante TEXT NOT NULL, legenda TEXT, concluido TEXT)`);

    await sql.unsafe(`CREATE TABLE IF NOT EXISTS candidaturas (
        id SERIAL PRIMARY KEY, usuario_id TEXT NOT NULL, vaga_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Em análise', criado_em TIMESTAMPTZ DEFAULT now(),
        UNIQUE (usuario_id, vaga_id))`);

    // Conversa entre empresa e candidato aprovado (uma conversa por candidatura)
    await sql.unsafe(`CREATE TABLE IF NOT EXISTS mensagens (
        id SERIAL PRIMARY KEY, candidatura_id INTEGER NOT NULL, autor TEXT NOT NULL,
        texto TEXT NOT NULL, lida BOOLEAN NOT NULL DEFAULT false, criado_em TIMESTAMPTZ DEFAULT now())`);
    await sql.unsafe(`CREATE INDEX IF NOT EXISTS mensagens_candidatura_idx ON mensagens (candidatura_id)`);

    // Fecha o acesso direto pela chave pública: só o servidor lê e grava estes dados
    for (const t of ['usuarios', 'empresas', 'candidaturas', 'mensagens'])
        await sql.unsafe(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);

    const info = await sql`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'vagas'`;
    info.forEach(c => { colunas[c.column_name] = c.data_type; });

    // Aulas em vídeo (só entram se a tabela estiver vazia)
    try {
        const [{ total }] = await sql`SELECT count(*)::int AS total FROM cursos`;
        if (total === 0)
            for (const [id, titulo, palestrante, legenda] of CURSOS_EXEMPLO)
                await sql`INSERT INTO cursos (id, titulo, palestrante, legenda) VALUES (${id}, ${titulo}, ${palestrante}, ${legenda})`;
    } catch (e) {
        console.warn('Não foi possível inserir as aulas:', e.message);
    }
    console.log('Banco de dados pronto.');
}

const idNumerico = () => /int|numeric/.test(colunas.id || '');
const formatarTags = lista => colunas.tags === 'ARRAY' ? lista : lista.join(', ');

let bancoPronto = null;
function garantirBanco() {
    if (!bancoPronto) bancoPronto = prepararBanco().catch(e => { bancoPronto = null; throw e; });
    return bancoPronto;
}

/* ===================== Senhas e sessão ===================== */
const SEGREDO = process.env.TOKEN_SECRET || crypto.createHash('sha256').update('trampolim:' + process.env.DATABASE_URL).digest('hex');

function hashSenha(senha) {
    const sal = crypto.randomBytes(16).toString('hex');
    return `scrypt$${sal}$${crypto.scryptSync(senha, sal, 32).toString('hex')}`;
}
const iguais = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
function conferirSenha(senha, salvo) {
    if (!salvo) return false;
    if (!salvo.startsWith('scrypt$')) return iguais(Buffer.from(senha), Buffer.from(salvo)); // cadastro antigo
    const [, sal, hash] = salvo.split('$');
    return iguais(crypto.scryptSync(senha, sal, 32), Buffer.from(hash, 'hex'));
}

const assinar = corpo => crypto.createHmac('sha256', SEGREDO).update(corpo).digest('base64url');
function criarToken(tipo, id) {
    const corpo = Buffer.from(JSON.stringify({ tipo, id: String(id), exp: Date.now() + 7 * 864e5 })).toString('base64url');
    return `${corpo}.${assinar(corpo)}`;
}
function lerToken(req) {
    const [corpo, assinatura] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
    if (!corpo || !assinatura || !iguais(Buffer.from(assinatura), Buffer.from(assinar(corpo)))) return null;
    const dados = JSON.parse(Buffer.from(corpo, 'base64url').toString());
    return dados.exp > Date.now() ? dados : null;
}
const exigir = tipo => (req, res, next) => {
    const sessao = lerToken(req);
    if (!sessao || (tipo && sessao.tipo !== tipo)) return falha(res, 401, 'Sua sessão expirou. Entre novamente.');
    req.sessao = sessao;
    next();
};

/* ===================== Utilidades ===================== */
const falha = (res, status, erro) => res.status(status).json({ sucesso: false, erro });
const txt = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const soDigitos = v => String(v ?? '').replace(/\D/g, '');
const normCnpj = v => String(v ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();   // aceita o CNPJ alfanumérico
const listaTxt = (v, max = 12) => (Array.isArray(v) ? v : []).slice(0, max).map(x => txt(x, 60)).filter(Boolean);
function lerLista(v) {
    for (let i = 0; i < 2 && typeof v === 'string'; i++) { try { v = JSON.parse(v); } catch { return []; } }
    return Array.isArray(v) ? v : [];
}
const STATUS_CAND = ['Em análise', 'Entrevista marcada', 'Aprovado(a)', 'Não seguiu'];

const usuarioPublico = u => ({
    id: String(u.id), nome: u.nome, email: u.email, cpf: u.cpf, telefone: u.telefone, genero: u.genero, cidade: u.cidade || '',
    necessidades: lerLista(u.perfil_assistivo), laudo: u.laudo_arquivo || '', cursos: lerLista(u.cursos_concluidos)
});
const empresaPublica = e => ({
    id: e.id, nome: e.nome, cnpj: e.cnpj, email: e.email, telefone: e.telefone, cidade: e.cidade,
    acessibilidade: lerLista(e.acessibilidade)
});
const vagaPublica = v => ({
    id: String(v.id), cargo: v.cargo, empresa: v.empresa, local: v.local, salario: v.salario,
    tags: v.tags, descricao: v.descricao, status: v.status || 'Aberta'
});

/* ===================== Rotas ===================== */
// Site (útil para rodar tudo no seu computador em http://localhost:3000)
for (const arquivo of ['index.html', 'script.js', 'style.css'])
    app.get(arquivo === 'index.html' ? ['/', '/index.html'] : '/' + arquivo, (req, res) => res.sendFile(path.join(__dirname, arquivo)));

app.use('/api', async (req, res, next) => { await garantirBanco(); next(); });

app.get('/api/health', async (req, res) => {
    await sql`SELECT 1`;
    res.json({ sucesso: true, banco: true, versao: 3 });
});

app.get('/api/vagas', async (req, res) => {
    const vagas = await sql`SELECT * FROM vagas WHERE coalesce(status, 'Aberta') = 'Aberta'`;
    // Vagas publicadas por empresas aparecem primeiro, da mais nova para a mais antiga
    vagas.sort((a, b) => (b.empresa_id ? 1 : 0) - (a.empresa_id ? 1 : 0) || String(b.id).localeCompare(String(a.id), 'pt', { numeric: true }) * (a.empresa_id ? 1 : -1));
    res.json(vagas.map(vagaPublica));
});

app.get('/api/cursos', async (req, res) => {
    res.json(await sql`SELECT id, titulo, palestrante, legenda FROM cursos ORDER BY id`);
});

/* ----- Contas ----- */
app.post('/api/cadastro', async (req, res) => {
    const b = req.body || {};
    const nome = txt(b.nome, 100), senha = String(b.senha ?? '');
    const email = txt(b.email, 100).toLowerCase() || null;
    const cpf = soDigitos(b.cpf) || null;

    if (!nome) return falha(res, 400, 'Informe o seu nome.');
    if (!email && !cpf) return falha(res, 400, 'Informe um e-mail ou CPF.');
    if (email && !email.includes('@')) return falha(res, 400, 'E-mail inválido.');
    if (cpf && cpf.length !== 11) return falha(res, 400, 'O CPF precisa ter 11 números.');
    if (senha.length < 6) return falha(res, 400, 'A senha precisa ter pelo menos 6 caracteres.');

    const [existe] = email
        ? await sql`SELECT 1 FROM usuarios WHERE lower(email) = ${email}`
        : await sql`SELECT 1 FROM usuarios WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = ${cpf}`;
    if (existe) return falha(res, 409, 'Este e-mail ou CPF já está cadastrado.');

    const [u] = await sql`
        INSERT INTO usuarios (nome, email, telefone, cpf, senha, genero)
        VALUES (${nome}, ${email}, ${txt(b.telefone, 20) || 'Não informado'}, ${cpf}, ${hashSenha(senha)}, ${txt(b.genero, 50) || 'Não informado'})
        RETURNING *`;
    res.status(201).json({ sucesso: true, token: criarToken('candidato', u.id), usuario: usuarioPublico(u) });
});

app.post('/api/empresas', async (req, res) => {
    const b = req.body || {};
    const nome = txt(b.nome, 100), email = txt(b.email, 100).toLowerCase(), cnpj = normCnpj(b.cnpj), senha = String(b.senha ?? '');

    if (!nome) return falha(res, 400, 'Informe o nome da empresa.');
    if (!email.includes('@')) return falha(res, 400, 'E-mail inválido.');
    if (cnpj.length !== 14) return falha(res, 400, 'O CNPJ precisa ter 14 caracteres.');
    if (senha.length < 6) return falha(res, 400, 'A senha precisa ter pelo menos 6 caracteres.');

    const [existe] = await sql`SELECT 1 FROM empresas WHERE lower(email) = ${email} OR cnpj = ${cnpj}`;
    if (existe) return falha(res, 409, 'Essa empresa já tem cadastro. Entre com a sua senha.');

    const [e] = await sql`
        INSERT INTO empresas (nome, cnpj, email, telefone, cidade, acessibilidade, senha)
        VALUES (${nome}, ${cnpj}, ${email}, ${txt(b.telefone, 20)}, ${txt(b.cidade, 100)}, '[]', ${hashSenha(senha)})
        RETURNING *`;
    res.status(201).json({ sucesso: true, token: criarToken('empresa', e.id), empresa: empresaPublica(e) });
});

app.post('/api/login', async (req, res) => {
    const tipo = req.body?.tipo === 'empresa' ? 'empresa' : 'candidato';
    const id = txt(req.body?.identificador, 100), senha = String(req.body?.senha ?? '');
    const email = id.includes('@') ? id.toLowerCase() : null;

    let contas;
    if (tipo === 'empresa') {
        contas = email ? await sql`SELECT * FROM empresas WHERE lower(email) = ${email}`
                       : await sql`SELECT * FROM empresas WHERE cnpj = ${normCnpj(id)}`;
    } else {
        contas = email ? await sql`SELECT * FROM usuarios WHERE lower(email) = ${email}`
                       : await sql`SELECT * FROM usuarios WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = ${soDigitos(id) || '-'}`;
    }
    const conta = contas.find(c => conferirSenha(senha, c.senha));
    if (!conta) return falha(res, 401, 'E-mail, CPF/CNPJ ou senha incorretos. Confira os dados e tente de novo.');

    // Senha antiga em texto puro é protegida no primeiro login
    if (tipo === 'candidato' && !conta.senha.startsWith('scrypt$'))
        await sql`UPDATE usuarios SET senha = ${hashSenha(senha)} WHERE id = ${conta.id}`;

    res.json({
        sucesso: true, token: criarToken(tipo, conta.id), tipo,
        ...(tipo === 'empresa' ? { empresa: empresaPublica(conta) } : { usuario: usuarioPublico(conta) })
    });
});

/* ----- Candidato ----- */
const buscarUsuario = async id => (await sql`SELECT * FROM usuarios WHERE id::text = ${id}`)[0];

app.get('/api/eu', exigir('candidato'), async (req, res) => {
    const u = await buscarUsuario(req.sessao.id);
    if (!u) return falha(res, 401, 'Conta não encontrada.');
    res.json({ sucesso: true, usuario: usuarioPublico(u) });
});

app.put('/api/perfil', exigir('candidato'), async (req, res) => {
    const nec = JSON.stringify(listaTxt(req.body?.necessidades));
    const laudo = txt(req.body?.laudo, 255);
    await sql`UPDATE usuarios SET perfil_assistivo = ${nec},
        laudo_arquivo = coalesce(${laudo || null}, laudo_arquivo) WHERE id::text = ${req.sessao.id}`;
    res.json({ sucesso: true, usuario: usuarioPublico(await buscarUsuario(req.sessao.id)) });
});

app.post('/api/cursos/:id/concluir', exigir('candidato'), async (req, res) => {
    const u = await buscarUsuario(req.sessao.id);
    if (!u) return falha(res, 401, 'Conta não encontrada.');
    const cursos = [...new Set([...lerLista(u.cursos_concluidos), txt(req.params.id, 50)])];
    await sql`UPDATE usuarios SET cursos_concluidos = ${JSON.stringify(cursos)} WHERE id::text = ${req.sessao.id}`;
    res.json({ sucesso: true, cursos });
});

app.get('/api/candidaturas', exigir('candidato'), async (req, res) => {
    const linhas = await sql`
        SELECT c.id::text AS id, v.id::text AS vaga_id, v.cargo, v.empresa, v.local, v.salario, c.status
        FROM candidaturas c JOIN vagas v ON v.id::text = c.vaga_id
        WHERE c.usuario_id = ${req.sessao.id} ORDER BY c.id DESC`;
    res.json(linhas);
});

// Retirar a própria candidatura (apaga também a conversa dela)
app.delete('/api/candidaturas/:id', exigir('candidato'), async (req, res) => {
    const [c] = await sql`SELECT id FROM candidaturas WHERE id::text = ${req.params.id} AND usuario_id = ${req.sessao.id}`;
    if (!c) return falha(res, 404, 'Candidatura não encontrada.');
    await sql`DELETE FROM mensagens WHERE candidatura_id = ${c.id}`;
    await sql`DELETE FROM candidaturas WHERE id = ${c.id}`;
    res.json({ sucesso: true });
});

// Editar os dados da conta do candidato
app.put('/api/conta', exigir('candidato'), async (req, res) => {
    const b = req.body || {};
    const nome = txt(b.nome, 100);
    if (!nome) return falha(res, 400, 'Informe o seu nome.');
    await sql`UPDATE usuarios SET nome = ${nome}, telefone = ${txt(b.telefone, 20) || 'Não informado'},
        cidade = ${txt(b.cidade, 100)} WHERE id::text = ${req.sessao.id}`;
    res.json({ sucesso: true, usuario: usuarioPublico(await buscarUsuario(req.sessao.id)) });
});

// Excluir a conta do candidato (pede a senha) e tudo o que ela tem
app.delete('/api/conta', exigir('candidato'), async (req, res) => {
    const u = await buscarUsuario(req.sessao.id);
    if (!u) return falha(res, 401, 'Conta não encontrada.');
    if (!conferirSenha(String(req.body?.senha ?? ''), u.senha)) return falha(res, 403, 'Senha incorreta. A conta não foi excluída.');
    await sql`DELETE FROM mensagens WHERE candidatura_id IN (SELECT id FROM candidaturas WHERE usuario_id = ${req.sessao.id})`;
    await sql`DELETE FROM candidaturas WHERE usuario_id = ${req.sessao.id}`;
    await sql`DELETE FROM usuarios WHERE id::text = ${req.sessao.id}`;
    res.json({ sucesso: true });
});

app.post('/api/candidaturas', exigir('candidato'), async (req, res) => {
    const vagaId = txt(req.body?.vaga_id, 60);
    const [vaga] = await sql`SELECT 1 FROM vagas WHERE id::text = ${vagaId} AND coalesce(status, 'Aberta') = 'Aberta'`;
    if (!vaga) return falha(res, 404, 'Esta vaga não está mais aberta.');
    await sql`INSERT INTO candidaturas (usuario_id, vaga_id) VALUES (${req.sessao.id}, ${vagaId})
        ON CONFLICT (usuario_id, vaga_id) DO NOTHING`;
    res.status(201).json({ sucesso: true });
});

/* ----- Empresa ----- */
const buscarEmpresa = async id => (await sql`SELECT * FROM empresas WHERE id = ${Number(id)}`)[0];

app.get('/api/empresa/painel', exigir('empresa'), async (req, res) => {
    const empresa = await buscarEmpresa(req.sessao.id);
    if (!empresa) return falha(res, 401, 'Conta não encontrada.');
    const vagas = await sql`SELECT * FROM vagas WHERE empresa_id = ${empresa.id}`;
    const candidaturas = await sql`
        SELECT c.id, u.nome AS "nomeCand", v.cargo, c.status
        FROM candidaturas c
        JOIN vagas v ON v.id::text = c.vaga_id
        JOIN usuarios u ON u.id::text = c.usuario_id
        WHERE v.empresa_id = ${empresa.id} ORDER BY c.id DESC`;
    // Sem e-mail, CPF ou telefone: a lista mostra só o que o painel exibe
    const candidatos = await sql`SELECT nome, cidade, perfil_assistivo, laudo_arquivo FROM usuarios ORDER BY id DESC LIMIT 200`;
    res.json({
        sucesso: true,
        empresa: empresaPublica(empresa),
        vagas: vagas.map(vagaPublica).sort((a, b) => b.id.localeCompare(a.id, 'pt', { numeric: true })),
        candidaturas: candidaturas.map(c => ({ ...c, id: String(c.id) })),
        candidatos: candidatos.map(c => ({ nome: c.nome, cidade: c.cidade || '', nec: lerLista(c.perfil_assistivo), laudo: !!c.laudo_arquivo }))
    });
});

app.post('/api/empresa/vagas', exigir('empresa'), async (req, res) => {
    const empresa = await buscarEmpresa(req.sessao.id);
    if (!empresa) return falha(res, 401, 'Conta não encontrada.');
    const b = req.body || {};
    const vaga = {
        cargo: txt(b.cargo, 100), empresa: empresa.nome, local: txt(b.local, 100), salario: txt(b.salario, 50),
        tags: formatarTags(listaTxt(b.tags, 6)), descricao: txt(b.descricao, 2000), empresa_id: empresa.id, status: 'Aberta'
    };
    if (!vaga.cargo || !vaga.local || !vaga.descricao) return falha(res, 400, 'Preencha cargo, local e descrição.');
    if (!idNumerico()) vaga.id = `pub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const [nova] = await sql`INSERT INTO vagas ${sql(vaga)} RETURNING *`;
    res.status(201).json({ sucesso: true, vaga: vagaPublica(nova) });
});

app.patch('/api/empresa/vagas/:id', exigir('empresa'), async (req, res) => {
    const status = req.body?.status === 'Encerrada' ? 'Encerrada' : 'Aberta';
    const linhas = await sql`UPDATE vagas SET status = ${status}
        WHERE id::text = ${req.params.id} AND empresa_id = ${Number(req.sessao.id)} RETURNING id`;
    if (!linhas.length) return falha(res, 404, 'Vaga não encontrada.');
    res.json({ sucesso: true });
});

app.patch('/api/empresa/candidaturas/:id', exigir('empresa'), async (req, res) => {
    const status = req.body?.status;
    if (!STATUS_CAND.includes(status)) return falha(res, 400, 'Etapa inválida.');
    const linhas = await sql`UPDATE candidaturas c SET status = ${status} FROM vagas v
        WHERE c.id::text = ${req.params.id} AND v.id::text = c.vaga_id AND v.empresa_id = ${Number(req.sessao.id)} RETURNING c.id`;
    if (!linhas.length) return falha(res, 404, 'Candidatura não encontrada.');
    res.json({ sucesso: true });
});

app.put('/api/empresa/perfil', exigir('empresa'), async (req, res) => {
    const b = req.body || {}, id = Number(req.sessao.id);
    const nome = txt(b.nome, 100), email = txt(b.email, 100).toLowerCase(), cnpj = normCnpj(b.cnpj);
    if (!nome || !email.includes('@') || cnpj.length !== 14) return falha(res, 400, 'Confira nome, e-mail e CNPJ.');
    const [outra] = await sql`SELECT 1 FROM empresas WHERE id <> ${id} AND (lower(email) = ${email} OR cnpj = ${cnpj})`;
    if (outra) return falha(res, 409, 'E-mail ou CNPJ já usado por outra empresa.');
    const [e] = await sql`UPDATE empresas SET nome = ${nome}, email = ${email}, cnpj = ${cnpj},
        telefone = ${txt(b.telefone, 20)}, cidade = ${txt(b.cidade, 100)},
        acessibilidade = ${JSON.stringify(listaTxt(b.acessibilidade))} WHERE id = ${id} RETURNING *`;
    await sql`UPDATE vagas SET empresa = ${nome} WHERE empresa_id = ${id}`;
    res.json({ sucesso: true, empresa: empresaPublica(e) });
});

// Editar o conteúdo de uma vaga da empresa
app.put('/api/empresa/vagas/:id', exigir('empresa'), async (req, res) => {
    const b = req.body || {};
    const cargo = txt(b.cargo, 100), local = txt(b.local, 100), descricao = txt(b.descricao, 2000);
    if (!cargo || !local || !descricao) return falha(res, 400, 'Preencha cargo, local e descrição.');
    const linhas = await sql`UPDATE vagas SET cargo = ${cargo}, local = ${local}, salario = ${txt(b.salario, 50)},
        descricao = ${descricao}, tags = ${formatarTags(listaTxt(b.tags, 6))}
        WHERE id::text = ${req.params.id} AND empresa_id = ${Number(req.sessao.id)} RETURNING *`;
    if (!linhas.length) return falha(res, 404, 'Vaga não encontrada.');
    res.json({ sucesso: true, vaga: vagaPublica(linhas[0]) });
});

// Excluir uma vaga da empresa, com as candidaturas e conversas dela
app.delete('/api/empresa/vagas/:id', exigir('empresa'), async (req, res) => {
    const [vaga] = await sql`SELECT id::text AS id FROM vagas WHERE id::text = ${req.params.id} AND empresa_id = ${Number(req.sessao.id)}`;
    if (!vaga) return falha(res, 404, 'Vaga não encontrada.');
    await sql`DELETE FROM mensagens WHERE candidatura_id IN (SELECT id FROM candidaturas WHERE vaga_id = ${vaga.id})`;
    await sql`DELETE FROM candidaturas WHERE vaga_id = ${vaga.id}`;
    await sql`DELETE FROM vagas WHERE id::text = ${vaga.id}`;
    res.json({ sucesso: true });
});

// Excluir a conta da empresa (pede a senha) com vagas, candidaturas e conversas
app.delete('/api/empresa/conta', exigir('empresa'), async (req, res) => {
    const e = await buscarEmpresa(req.sessao.id);
    if (!e) return falha(res, 401, 'Conta não encontrada.');
    if (!conferirSenha(String(req.body?.senha ?? ''), e.senha)) return falha(res, 403, 'Senha incorreta. A conta não foi excluída.');
    await sql`DELETE FROM mensagens WHERE candidatura_id IN (
        SELECT c.id FROM candidaturas c JOIN vagas v ON v.id::text = c.vaga_id WHERE v.empresa_id = ${e.id})`;
    await sql`DELETE FROM candidaturas WHERE vaga_id IN (SELECT id::text FROM vagas WHERE empresa_id = ${e.id})`;
    await sql`DELETE FROM vagas WHERE empresa_id = ${e.id}`;
    await sql`DELETE FROM empresas WHERE id = ${e.id}`;
    res.json({ sucesso: true });
});

/* ----- Mensagens (empresa <-> candidato aprovado) ----- */
// Descobre se a conversa pertence a quem está logado (candidato dono ou empresa dona da vaga)
async function acharConversa(sessao, id) {
    const [c] = sessao.tipo === 'empresa'
        ? await sql`SELECT c.id, c.status, v.cargo, u.nome AS outro FROM candidaturas c
            JOIN vagas v ON v.id::text = c.vaga_id JOIN usuarios u ON u.id::text = c.usuario_id
            WHERE c.id::text = ${id} AND v.empresa_id = ${Number(sessao.id)}`
        : await sql`SELECT c.id, c.status, v.cargo, v.empresa AS outro FROM candidaturas c
            JOIN vagas v ON v.id::text = c.vaga_id
            WHERE c.id::text = ${id} AND c.usuario_id = ${sessao.id}`;
    return c;
}

app.get('/api/conversas', exigir(), async (req, res) => {
    const deEmpresa = req.sessao.tipo === 'empresa';
    const outroAutor = deEmpresa ? 'candidato' : 'empresa';
    const linhas = deEmpresa
        ? await sql`SELECT c.id::text AS id, v.cargo, u.nome AS outro, c.status,
            (SELECT texto FROM mensagens m WHERE m.candidatura_id = c.id ORDER BY m.id DESC LIMIT 1) AS ultima,
            (SELECT count(*)::int FROM mensagens m WHERE m.candidatura_id = c.id AND NOT m.lida AND m.autor = ${outroAutor}) AS nao_lidas
            FROM candidaturas c JOIN vagas v ON v.id::text = c.vaga_id JOIN usuarios u ON u.id::text = c.usuario_id
            WHERE v.empresa_id = ${Number(req.sessao.id)}
              AND (c.status = 'Aprovado(a)' OR EXISTS (SELECT 1 FROM mensagens m WHERE m.candidatura_id = c.id))
            ORDER BY c.id DESC`
        : await sql`SELECT c.id::text AS id, v.cargo, v.empresa AS outro, c.status,
            (SELECT texto FROM mensagens m WHERE m.candidatura_id = c.id ORDER BY m.id DESC LIMIT 1) AS ultima,
            (SELECT count(*)::int FROM mensagens m WHERE m.candidatura_id = c.id AND NOT m.lida AND m.autor = ${outroAutor}) AS nao_lidas
            FROM candidaturas c JOIN vagas v ON v.id::text = c.vaga_id
            WHERE c.usuario_id = ${req.sessao.id}
              AND (c.status = 'Aprovado(a)' OR EXISTS (SELECT 1 FROM mensagens m WHERE m.candidatura_id = c.id))
            ORDER BY c.id DESC`;
    res.json(linhas);
});

app.get('/api/mensagens/:id', exigir(), async (req, res) => {
    const conversa = await acharConversa(req.sessao, req.params.id);
    if (!conversa) return falha(res, 404, 'Conversa não encontrada.');
    const eu = req.sessao.tipo === 'empresa' ? 'empresa' : 'candidato';
    await sql`UPDATE mensagens SET lida = true WHERE candidatura_id = ${conversa.id} AND autor <> ${eu} AND NOT lida`;
    const msgs = await sql`SELECT id, autor, texto, criado_em FROM mensagens WHERE candidatura_id = ${conversa.id} ORDER BY id`;
    res.json({
        sucesso: true, cargo: conversa.cargo, outro: conversa.outro, status: conversa.status,
        pode_enviar: conversa.status === 'Aprovado(a)',
        mensagens: msgs.map(m => ({ id: m.id, minha: m.autor === eu, texto: m.texto, criado_em: m.criado_em }))
    });
});

app.post('/api/mensagens/:id', exigir(), async (req, res) => {
    const conversa = await acharConversa(req.sessao, req.params.id);
    if (!conversa) return falha(res, 404, 'Conversa não encontrada.');
    if (conversa.status !== 'Aprovado(a)') return falha(res, 403, 'A conversa só fica aberta para candidaturas aprovadas.');
    const texto = txt(req.body?.texto, 1000);
    if (!texto) return falha(res, 400, 'Escreva uma mensagem.');
    const autor = req.sessao.tipo === 'empresa' ? 'empresa' : 'candidato';
    const [m] = await sql`INSERT INTO mensagens (candidatura_id, autor, texto) VALUES (${conversa.id}, ${autor}, ${texto})
        RETURNING id, texto, criado_em`;
    res.status(201).json({ sucesso: true, mensagem: { id: m.id, minha: true, texto: m.texto, criado_em: m.criado_em } });
});

// Qualquer erro não previsto
app.use((erro, req, res, next) => {
    console.error('Erro no servidor:', erro);
    if (erro.code === '23505') return falha(res, 409, 'Este cadastro já existe.');
    falha(res, erro.status || 500, 'Erro no servidor. Tente novamente em instantes.');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}! 🚀`);
    garantirBanco().catch(e => console.error('Falha ao preparar o banco:', e.message));
});
