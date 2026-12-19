// Mock Room: avisa o aluno por e-mail quando a correção é liberada.
// Roda no Google Apps Script (script.google.com) e envia pelo Gmail de quem implantar.
const SEGREDO = 'COLE_O_SEGREDO'; // igual ao do email.sql. Sem ele, ninguém consegue usar este script.
const SITE = 'https://mat054.github.io/mock-room/';

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.secret !== SEGREDO) return ContentService.createTextOutput('recusado');
  const secao = d.section.charAt(0).toUpperCase() + d.section.slice(1), link = SITE + '#/resultado/' + d.attempt;
  const h = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  MailApp.sendEmail({
    to: d.to,
    name: 'Mock Room',
    subject: `Sua correção está pronta: ${d.test}, ${secao}`,
    body: `Olá, ${d.name}!\n\nA correção da seção ${secao} do ${d.test} foi liberada.\nVeja sua nota e os comentários aqui: ${link}\n\nMock Room`,
    htmlBody: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#17262b;max-width:520px">
      <p>Olá, ${h(d.name)}!</p>
      <p>A correção da seção <b>${h(secao)}</b> do <b>${h(d.test)}</b> foi liberada.</p>
      <p><a href="${h(link)}" style="display:inline-block;background:#0d4f5c;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Ver minha correção</a></p>
      <p style="color:#55666c;font-size:14px">Se o site pedir, entre com seu e-mail e senha.</p></div>`,
  });
  return ContentService.createTextOutput('enviado');
}
