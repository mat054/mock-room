# Mock Room

Simulados do TOEFL com áudio na página, gravação de voz, cronômetro por módulo, correção automática e área do professor.

O site é estático (GitHub Pages). Contas, respostas, gravações e simulados ficam no Supabase, atrás do login. **Nenhum simulado, áudio ou gabarito vai para o repositório**: a pasta `conteudo/` está no `.gitignore`.

## Usar só neste computador

```bash
python3 -m http.server 4173
```

Abra http://localhost:4173. Com o `config.js` vazio, tudo fica salvo no navegador e os simulados de `conteudo/` aparecem sozinhos.

## Colocar no ar

1. **Supabase**: crie uma conta e um projeto gratuito em https://supabase.com.
2. **Banco**: em *SQL Editor*, cole `supabase/setup.sql` inteiro e clique em *Run*. Copie o código de convite do administrador que aparece no resultado.
3. **Login**: em *Authentication → Sign In / Providers → Email*, desligue *Confirm email*. Quem controla a entrada são os convites.
4. **Chaves**: em *Project Settings → API Keys*, copie a URL do projeto e a *publishable key* para o `config.js`. Nunca use a *secret key*.
5. **GitHub**: envie esta pasta para um repositório público e ligue *Settings → Pages → Deploy from a branch → main*.
6. **Administrador**: abra `https://SEU-USUARIO.github.io/REPOSITORIO/#/convite/CODIGO` e crie o acesso. Ele faz tudo: corrige, edita simulados, faz provas e gerencia pessoas.
7. **Simulados**: como administrador ou professor, use *Simulados → Importar pasta* com `conteudo/practice-test-1` e depois `conteudo/practice-test-2`.
8. **Pessoas**: em *Pessoas*, crie o link de convite de professores e alunos. O professor convida só alunos. Em *Simulados*, marque quem pode fazer o quê.

## Bom saber

- No plano gratuito, o Supabase pausa projetos parados por cerca de uma semana. Para voltar, clique em *Restore* no painel. Os dados continuam lá.
- Sair no meio de um módulo (botão *Exit* ou seta de voltar) descarta o que foi feito nele. Fechar a aba ou perder a internet não: as respostas ficam, mas o cronômetro continua correndo.
- Senha esquecida: troque em *Authentication → Users*, no painel do Supabase.
- O cronômetro roda no navegador do aluno. Serve para treino, não é à prova de trapaça.

## Testes

```bash
node js/score.test.mjs
```
