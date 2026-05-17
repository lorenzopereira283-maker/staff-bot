require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  Colors,
} = require('discord.js');

// ── Configurações ────────────────────────────────────────────────────────────
const TEMPO_LIMITE_MS = (parseInt(process.env.TEMPO_LIMITE) || 60) * 1000;
const LOG_CHANNEL_ID  = process.env.LOG_CHANNEL_ID;

// ── Perguntas do formulário ──────────────────────────────────────────────────
// Podes editar à vontade!
const PERGUNTAS = [
  'Qual o teu nome (nome real)?',
  'Quantos anos tens?',
  'Qual é o teu nick dentro do servidor?',
  'Há quanto tempo jogas neste servidor?',
  'Que cargo queres candidatar-te?',
  'Porquê queres fazer parte da staff?',
  'Já tiveste experiência como staff noutros servidores? Se sim, onde?',
  'Qual é a tua disponibilidade semanal (horas por dia)?',
  'Tens microfone de boa qualidade e estabilidade de internet?',
  'Tem algo mais que queiras dizer sobre ti ou a tua candidatura?',
];

// ── Cliente Discord ──────────────────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});

// Guarda os dados de candidatura em curso: userId → { threadId, respostas, timeoutId, collector }
const candidaturas = new Map();

// ════════════════════════════════════════════════════════════════════════════
//  BOT PRONTO
// ════════════════════════════════════════════════════════════════════════════
client.once('ready', () => {
  console.log(`✅  Bot online como ${client.user.tag}`);
});

// ════════════════════════════════════════════════════════════════════════════
//  COMANDO: !recrutamento  (apenas admins)
//  Envia o embed com o botão no canal atual
// ════════════════════════════════════════════════════════════════════════════
client.on('messageCreate', async (msg) => {
  if (msg.author.bot) return;
  if (msg.content !== '!recrutamento') return;
  if (!msg.member?.permissions.has(PermissionFlagsBits.Administrator)) {
    return msg.reply({ content: '❌ Apenas administradores podem usar este comando.', flags: 64 });
  }

  const embed = new EmbedBuilder()
    .setTitle('📋 Recrutamento da Staff')
    .setDescription(
      'Quer fazer parte da staff?\n\n' +
      'Clique no botão abaixo para abrir a tua thread privada de recrutamento.\n' +
      'O formulário será enviado pergunta por pergunta.'
    )
    .setFooter({ text: 'Bot de recrutamento • WolfSide' })
    .setColor(Colors.Blurple)
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('quero_ser_staff')
      .setLabel('QUERO SER STAFF')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('📝')
  );

  await msg.channel.send({ embeds: [embed], components: [row] });
  await msg.delete().catch(() => {});
});

// ════════════════════════════════════════════════════════════════════════════
//  INTERAÇÕES (botão + coleta de respostas)
// ════════════════════════════════════════════════════════════════════════════
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton()) return;
  if (interaction.customId !== 'quero_ser_staff') return;

  await interaction.deferReply({ ephemeral: true });

  const userId = interaction.user.id;

  // Já tem candidatura em aberto?
  if (candidaturas.has(userId)) {
    const dados = candidaturas.get(userId);
    return interaction.editReply({
      content: `⚠️ Você já possui uma thread aberta: <#${dados.threadId}>\nResponde as perguntas lá!`,
    });
  }

  // Cria thread privada
  let thread;
  try {
    thread = await interaction.channel.threads.create({
      name: `staff-${interaction.user.username}-${interaction.user.id}`,
      type: ChannelType.PrivateThread,
      invitable: false,
      reason: 'Candidatura de staff aberta pelo utilizador',
    });
  } catch (err) {
    console.error('Erro ao criar thread:', err);
    return interaction.editReply({
      content: '❌ Não foi possível criar a thread privada. Verifica se o bot tem as permissões corretas.',
    });
  }

  // Adiciona o candidato à thread
  await thread.members.add(userId).catch(console.error);

  // Regista candidatura
  candidaturas.set(userId, {
    threadId: thread.id,
    respostas: [],
    timeoutId: null,
    collector: null,
  });

  await interaction.editReply({
    content: `✅ A tua thread de candidatura foi criada: <#${thread.id}>\nResponde às perguntas lá dentro!`,
  });

  // Começa o formulário
  await fazerPergunta(thread, interaction.user, 0);
});

// ════════════════════════════════════════════════════════════════════════════
//  FUNÇÃO: fazerPergunta
// ════════════════════════════════════════════════════════════════════════════
async function fazerPergunta(thread, user, indice) {
  const dados = candidaturas.get(user.id);
  if (!dados) return;

  const tempoSegundos = TEMPO_LIMITE_MS / 1000;

  const embed = new EmbedBuilder()
    .setTitle('📋 Formulário para Staff')
    .setDescription(`<@${user.id}>, responde à pergunta abaixo nesta thread.`)
    .addFields(
      {
        name: `❓ Pergunta ${indice + 1}/${PERGUNTAS.length}`,
        value: `**${PERGUNTAS[indice]}**`,
      },
      {
        name: '📊 Progresso',
        value: `${indice}/${PERGUNTAS.length} respostas registadas`,
        inline: true,
      },
      {
        name: '⏱️ Tempo limite',
        value: `Responde em **${tempoSegundos} segundos**.\nEnvia a resposta numa única mensagem.`,
        inline: true,
      }
    )
    .setColor(Colors.Blurple)
    .setFooter({ text: `Candidatura de ${user.username}` })
    .setTimestamp();

  await thread.send({ content: `<@${user.id}>`, embeds: [embed] });

  // Coletor de mensagens — só aceita mensagens do candidato
  const collector = thread.createMessageCollector({
    filter: (msg) => msg.author.id === user.id && !msg.author.bot,
    max: 1,
    time: TEMPO_LIMITE_MS,
  });

  dados.collector = collector;

  // ── Resposta recebida ───────────────────────────────────────────────────
  collector.on('collect', async (msg) => {
    clearTimeout(dados.timeoutId);
    dados.respostas.push(msg.content.trim());

    const proximoIndice = indice + 1;

    if (proximoIndice >= PERGUNTAS.length) {
      // Todas as perguntas respondidas!
      await concluirFormulario(thread, user, dados);
    } else {
      // Próxima pergunta
      await fazerPergunta(thread, user, proximoIndice);
    }
  });

  // ── Tempo esgotado ──────────────────────────────────────────────────────
  collector.on('end', async (collected, reason) => {
    if (reason !== 'time') return; // se foi por 'limit' (respondeu), ignora
    if (!candidaturas.has(user.id)) return; // já foi concluído

    candidaturas.delete(user.id);

    const embedTimeout = new EmbedBuilder()
      .setTitle('⏰ Tempo esgotado!')
      .setDescription(
        `<@${user.id}>, não respondeste a tempo (${tempoSegundos}s).\n` +
        'A thread será fechada em **5 segundos**.\n\n' +
        'Podes tentar novamente mais tarde.'
      )
      .setColor(Colors.Red)
      .setTimestamp();

    await thread.send({ embeds: [embedTimeout] });
    await sleep(5000);
    await thread.delete('Candidatura expirada por inatividade').catch(console.error);
  });
}

// ════════════════════════════════════════════════════════════════════════════
//  FUNÇÃO: concluirFormulario
// ════════════════════════════════════════════════════════════════════════════
async function concluirFormulario(thread, user, dados) {
  candidaturas.delete(user.id);

  // Embed de conclusão para o candidato
  const embedConclusao = new EmbedBuilder()
    .setTitle('✅ Candidatura Submetida!')
    .setDescription(
      `Obrigado pela tua candidatura, <@${user.id}>! 🎉\n\n` +
      'As tuas respostas foram registadas e serão analisadas pela nossa equipa.\n' +
      'Receberás uma resposta em breve.'
    )
    .setColor(Colors.Green)
    .setTimestamp();

  await thread.send({ embeds: [embedConclusao] });

  // Envia as respostas para o canal de logs (se configurado)
  if (LOG_CHANNEL_ID) {
    const logChannel = thread.guild.channels.cache.get(LOG_CHANNEL_ID);
    if (logChannel) {
      const respostasTexto = PERGUNTAS
        .map((pergunta, i) => `**${i + 1}. ${pergunta}**\n> ${dados.respostas[i] ?? '*(sem resposta)*'}`)
        .join('\n\n');

      const embedLog = new EmbedBuilder()
        .setTitle(`📥 Nova Candidatura de Staff`)
        .setDescription(`**Candidato:** <@${user.id}> (${user.tag})\n**ID:** \`${user.id}\`\n\n${respostasTexto}`)
        .setColor(Colors.Yellow)
        .setThumbnail(user.displayAvatarURL({ dynamic: true }))
        .setFooter({ text: `Thread: ${thread.name}` })
        .setTimestamp();

      await logChannel.send({ embeds: [embedLog] }).catch(console.error);
    }
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  UTILITÁRIO
// ════════════════════════════════════════════════════════════════════════════
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ════════════════════════════════════════════════════════════════════════════
//  LOGIN
// ════════════════════════════════════════════════════════════════════════════
client.login(process.env.DISCORD_TOKEN);
