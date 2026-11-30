'use strict';

// Assistente autónomo do MyOffice. Usa o motor próprio de regras, sem modelos externos.
(function () {
  const MO = window.MO;
  const { h } = MO;
  let root, messages, input, sendButton, busy = false;
  const history = [];

  // Ações que a resposta pode trazer: inserir uma fórmula nas Folhas ou um rascunho no Texto.
  function actionButton(action) {
    const run = () => {
      // Na aplicação instalada, as Folhas e o Texto estão noutras janelas.
      if (MO.solo && window.api) {
        window.api.deliver(action.kind === 'formula' ? 'sheets' : 'writer', action);
        return;
      }
      if (action.kind === 'formula' && MO.modules.sheets.assist) {
        MO.showView('sheets');
        MO.modules.sheets.assist.put(action.value);
        MO.toast(`Fórmula inserida em ${MO.modules.sheets.assist.activeAddr()}.`);
      } else if (action.kind === 'draft' && MO.modules.writer.assist) {
        MO.showView('writer');
        MO.modules.writer.assist.insert(action.html);
        MO.toast('Rascunho inserido no Texto.');
      }
    };
    return h('button', { type: 'button', class: 'btn mo-assistant-action', onclick: run }, action.label);
  }

  function copyButton(text) {
    return h('button', { type: 'button', class: 'btn mo-assistant-copy', title: 'Copiar a resposta', onclick: async (e) => {
      try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copiado ✓'; setTimeout(() => { e.target.textContent = 'Copiar'; }, 1500); } catch { MO.toast('Não foi possível copiar.'); }
    } }, 'Copiar');
  }

  function sourceLabel(meta) {
    if (!meta || !meta.source) return null;
    if (meta.source === 'online') {
      const where = meta.provider === 'eu' ? 'servidor europeu' : meta.provider === 'xiaomi' ? 'Xiaomi MiMo' : 'IA online';
      return `IA online · ${where}${meta.mode === 'pro' ? ' (Pro)' : ''} · ${meta.credits || 0} crédito(s)${Number.isFinite(meta.left) ? ` · restam ${meta.left}` : ''}`;
    }
    return 'Assistente local · sem Internet';
  }

  function addMessage(role, text, extra, action, suggestions, meta) {
    if (!messages) return;
    const empty = messages.querySelector('.mo-assistant-empty');
    if (empty) empty.remove();
    const item = h('article', { class: 'mo-assistant-message ' + role }, text);
    if (meta && meta.note) item.append(h('p', { class: 'mo-assistant-note' }, meta.note));
    const label = sourceLabel(meta);
    if (label) item.append(h('p', { class: 'mo-assistant-source' }, label));
    if (meta && Number.isFinite(meta.left)) updateCredits(meta.left);
    if (role === 'ai' && !extra) {
      const row = h('div', { class: 'mo-assistant-actions' });
      if (action && (action.kind === 'formula' || action.kind === 'draft')) row.append(actionButton(action));
      row.append(copyButton(text));
      item.append(row);
    }
    // Perguntas sugeridas: clicar envia-as.
    if (Array.isArray(suggestions) && suggestions.length) {
      item.append(h('div', { class: 'mo-assistant-suggest' }, suggestions.slice(0, 3).map((q) => h('button', { type: 'button', onclick: () => send(q) }, q))));
    }
    if (extra) item.classList.add(extra);
    messages.append(item);
    messages.scrollTop = messages.scrollHeight;
  }

  function setBusy(value) {
    busy = value;
    sendButton.disabled = value;
    sendButton.textContent = value ? 'A pensar…' : 'Enviar';
    input.disabled = value;
  }

  async function send(text) {
    const prompt = String(text || input.value).trim();
    if (!prompt || busy) return;
    input.value = '';
    addMessage('user', prompt);
    history.push({ role: 'user', content: prompt });
    setBusy(true);
    try {
      const api = window.api && window.api.ai;
      let request = { module: 'assistant', task: 'chat', content: history.slice(-6).map((m) => (m.role === 'user' ? 'Utilizador: ' : 'Assistente: ') + m.content).join('\n\n') };
      // Pedidos sobre o documento ou a folha abertos usam o conteúdo real.
      const q = prompt.toLocaleLowerCase('pt-PT').normalize('NFD').replace(/\p{M}/gu, '');
      if (/\b(resum|rev|analis|melhor|corrig)\w*\b.*\b(documento|texto)\b|\b(meu|este|o) (documento|texto)\b/.test(q)) {
        const text = (MO.solo && window.api ? await window.api.contentOf('writer') : MO.modules.writer.assist ? MO.modules.writer.assist.text() : '').trim();
        if (!text) throw new Error('Não encontrei texto. Abra o documento no Texto e volte a perguntar.');
        request = { module: 'writer', task: 'review', content: text.slice(0, 6000) };
      } else if (/\b(analis|resum|estatistic|tendencia)\w*\b.*\b(folha|tabela|dados|livro)\b|\b(minha|esta|a) (folha|tabela)\b/.test(q)) {
        const table = MO.solo && window.api ? await window.api.contentOf('sheets') : MO.modules.sheets.assist ? MO.modules.sheets.assist.table() : '';
        if (!table) throw new Error('Não encontrei dados. Abra a folha nas Folhas e volte a perguntar.');
        request = { module: 'sheets', task: 'analyse', content: table };
      }
      // Pedidos de fórmulas levam a folha aberta, para a IA usar os endereços reais e o MyOffice validar o resultado.
      if (request.task === 'chat' && /\b(formula|calcul|soma|media|contar|quantos|procv|percentagem|maximo|minimo|coluna|celula)/.test(q)) {
        const sheet = MO.solo && window.api ? await window.api.contentOf('sheets') : MO.modules.sheets.assist ? MO.modules.sheets.assist.table() : '';
        if (sheet) request.sheet = sheet;
      }
      const response = api
        ? await api.assist(request)
        : MO.Assistant.assist(request);
      if (response.error) throw new Error(response.error);
      const answer = response.answer || 'Não consegui formular uma resposta. Tente novamente.';
      history.push({ role: 'assistant', content: answer });
      addMessage('ai', answer, null, response.action, response.suggestions, response);
    } catch (error) {
      addMessage('ai', error.message || 'Ocorreu um erro ao contactar a IA.', 'error');
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  function show() { if (input) input.focus(); }

  let creditsEl = null;
  function updateCredits(left) {
    if (creditsEl) creditsEl.textContent = Number.isFinite(left) ? `IA online: restam ${left} créditos` : '';
  }

  // Definições da IA online: servidor, chave da conta, modelo e aviso de para onde vão os dados.
  async function onlineSettings() {
    const api = window.api && window.api.ai && window.api.ai.online;
    if (!api) return MO.toast('A IA online só está disponível na aplicação instalada.');
    const cur = await api.get();
    if (cur.policyBlocked) return MO.dialog({ title: 'IA online', message: 'A sua organização desligou a IA online neste computador (politicas.json). O assistente local continua disponível.', okLabel: 'Fechar', cancelLabel: '' });
    const enabled = h('input', { type: 'checkbox', checked: cur.enabled || undefined });
    const url = h('input', { type: 'text', value: cur.url, placeholder: 'https://ia.exemplo.pt' });
    const key = h('input', { type: 'password', placeholder: cur.hasKey ? 'Chave guardada (escreva para a substituir)' : 'mo_…', autocomplete: 'off' });
    const mode = h('select', null, h('option', { value: 'flash' }, 'Rápido (1 crédito por pedido)'), h('option', { value: 'pro' }, 'Avançado (3 créditos por pedido)'));
    mode.value = cur.mode;
    const status = h('p', { class: 'mo-assistant-note' }, '');
    const dlg = h('dialog', { class: 'mo-dialog' }, h('form', { method: 'dialog' },
      h('h2', null, 'IA online'),
      h('p', null, 'Com a IA online ligada, o texto do pedido (e o documento ou a folha, quando os pede) é enviado para o servidor de IA indicado. As contas, como "15% de 230", continuam a ser feitas no computador. Sem ligação ou sem créditos, responde o assistente local.'),
      h('label', { class: 'draw-check' }, enabled, 'Usar a IA online'),
      h('label', null, h('span', null, 'Servidor de IA'), url),
      h('label', null, h('span', null, 'Chave da conta'), key),
      h('label', null, h('span', null, 'Modelo'), mode),
      status,
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn', onclick: async () => { const r = await api.set({ url: url.value, key: key.value }); if (r && r.error) { status.textContent = r.error; return; } key.value = ''; const me = await api.me(); status.textContent = me && !me.error ? `Ligação certa · plano ${me.planLabel} · ${me.left} de ${me.monthly} créditos este mês · ${me.provider === 'eu' ? 'dados tratados na UE' : 'dados tratados pela Xiaomi (Singapura ou Europa)'}` : `Sem ligação: ${me ? me.error : 'erro'}`; } }, 'Testar ligação'),
        h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
        h('button', { type: 'submit', class: 'btn primary' }, 'Guardar'))));
    dlg.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await api.set({ enabled: enabled.checked, url: url.value, key: key.value, mode: mode.value });
      if (r && r.error) { status.textContent = r.error; return; }
      dlg.close();
      MO.toast(r.enabled ? 'IA online ligada.' : 'IA online desligada; responde o assistente local.');
      if (r.enabled) { const me = await api.me(); if (me && !me.error) updateCredits(me.left); } else updateCredits(NaN);
    });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  function newChat() {
    history.length = 0;
    messages.replaceChildren(h('p', { class: 'mo-assistant-empty' }, 'Conversa nova. Em que posso ajudar?'));
    input.focus();
  }

  function init(container) {
    messages = h('div', { class: 'mo-assistant-messages', 'aria-live': 'polite' },
      h('p', { class: 'mo-assistant-empty' }, 'Olá! Pergunte como fazer algo ("como unir células?"), peça uma fórmula ("média de C2 a C20"), uma conta ("15% de 230", "IVA de 100", "dias entre 01/02/2026 e 15/03/2026"), um rascunho ("escreve uma proposta comercial para…") ou a estrutura de uma apresentação.')
    );
    input = h('textarea', { rows: 2, placeholder: 'Escreva a sua pergunta…', 'aria-label': 'Mensagem para o Assistente' });
    sendButton = h('button', { type: 'button', onclick: () => send() }, 'Enviar');
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); }
    });
    const shortcuts = [
      ['Fórmula', 'Quantos valores maiores que 100 há de B2 a B20?'],
      ['Contas', 'IVA de 250 euros'],
      ['Escrever', 'Escreve uma carta de candidatura a assistente administrativo'],
      ['O meu documento', 'Resume o meu documento'],
      ['A minha folha', 'Analisa a minha folha'],
      ['Ajuda', 'Como fixar a primeira linha?'],
      ['Diapositivos', 'Cria uma apresentação sobre o lançamento do produto'],
      ['Notas', 'Como faço uma lista de tarefas nas Notas?']
    ];
    root = h('main', { class: 'mo-assistant' },
      h('header', { class: 'mo-assistant-hero' },
        h('span', { class: 'mo-assistant-kicker' }, 'MYOFFICE · INTELIGÊNCIA ARTIFICIAL'),
        h('h1', null, 'Em que posso ajudar?'),
        h('p', null, 'Guias passo a passo para os nove programas, contas feitas na hora, fórmulas a partir de uma frase, rascunhos de cartas e propostas, estruturas de apresentação e análise de texto e tabelas. Tudo no seu computador, sem Internet; as respostas seguem regras próprias e têm limites.')
      ),
      h('section', { class: 'mo-assistant-shortcuts', 'aria-label': 'Sugestões rápidas' },
        shortcuts.map(([label, prompt]) => h('button', { type: 'button', onclick: () => send(prompt) },
          h('strong', null, label), h('small', null, prompt)
        ))
      ),
      h('section', { class: 'mo-assistant-chat', 'aria-label': 'Conversa com o Assistente' },
        messages,
        h('form', { class: 'mo-assistant-compose', onsubmit: (event) => { event.preventDefault(); send(); } }, input, sendButton),
        h('div', { class: 'mo-assistant-tools' },
          (creditsEl = h('span', { class: 'mo-assistant-credits' })),
          h('button', { type: 'button', class: 'btn', onclick: onlineSettings, title: 'Ligar a IA online (créditos) e escolher o servidor' }, 'IA online…'),
          h('button', { type: 'button', class: 'btn', onclick: newChat, title: 'Apagar a conversa e começar outra' }, 'Nova conversa')),
        h('div', { class: 'mo-assistant-foot' }, 'A IA pode cometer erros. Confirme fórmulas, números e informação importante. · Enter para enviar, Shift+Enter para nova linha.')
      )
    );
    container.replaceChildren(root);
  }

  MO.AssistantApp = { init, show };
})();
