// Mock Room: avisa o aluno quando a correção é liberada e o professor quando um simulado inteiro é entregue.
// Roda no Google Apps Script (script.google.com) e envia pelo Gmail de quem implantar.
const SEGREDO = 'COLE_O_SEGREDO'; // igual ao do email.sql. Sem ele, ninguém consegue usar este script.
const SITE = 'https://mat054.github.io/mock-room/';

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.secret !== SEGREDO) return ContentService.createTextOutput('recusado');
  const h = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const envia = (assunto, texto, html, botao, link) => MailApp.sendEmail({
    to: d.to,
    name: 'Mock Room',
    subject: assunto,
    body: `Olá, ${d.name}!\n\n${texto} ${link}\n\nMock Room`,
    htmlBody: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#17262b;max-width:520px">
      <p>Olá, ${h(d.name)}!</p>
      <p>${html}</p>
      <p><a href="${h(link)}" style="display:inline-block;background:#0d4f5c;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${botao}</a></p>
      <p style="color:#55666c;font-size:14px">Se o site pedir, entre com seu e-mail e senha.</p></div>`,
  });
  if (d.kind === 'finished') {
    envia(`Simulado para corrigir: ${d.student}, ${d.test}`,
      `${d.student} terminou o ${d.test}. Todas as seções já podem ser corrigidas.\nAbra as correções aqui:`,
      `<b>${h(d.student)}</b> terminou o <b>${h(d.test)}</b>. Todas as seções já podem ser corrigidas.`, 'Abrir correções', SITE + '#/correcoes');
  } else {
    const secao = d.section.charAt(0).toUpperCase() + d.section.slice(1);
    envia(`Sua correção está pronta: ${d.test}, ${secao}`,
      `A correção da seção ${secao} do ${d.test} foi liberada.\nVeja sua nota e os comentários aqui:`,
      `A correção da seção <b>${h(secao)}</b> do <b>${h(d.test)}</b> foi liberada.`, 'Ver minha correção', SITE + '#/resultado/' + d.attempt);
  }
  return ContentService.createTextOutput('enviado');
}
