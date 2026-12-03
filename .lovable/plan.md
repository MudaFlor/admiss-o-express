# Central de alertas (sino do topo)

## O que muda para o RH
- O sino do topo abre uma lista com os avisos mais recentes, do mais novo para o mais antigo.
- Um número vermelho mostra quantos avisos ainda não foram lidos. Quando não há avisos novos, a bolinha some.
- Cada aviso mostra o que aconteceu, o nome do candidato e há quanto tempo, por exemplo "Documentos enviados · Maria Silva · há 2 h".
- Clicar no aviso abre a ficha do candidato e marca o aviso como lido. Há também o botão "Marcar todos como lidos".
- Avisos novos aparecem sem recarregar a página.

## Avisos exibidos (são eventos que o sistema já registra)
- Novo candidato cadastrado
- Documentos enviados pelo candidato
- Candidato aprovado, rejeitado ou reaberto
- Lembrete de link enviado
- Pedido de exclusão de dados (LGPD), em destaque

## Detalhes técnicos
- Fonte: a tabela `public.notifications` já existente (event, candidate_id, payload, created_at), que o RH já pode ler pelas regras de acesso (`is_hr`).
- Nova tabela `public.notification_reads (user_id uuid, notification_id uuid, read_at)` com chave composta. As regras de acesso deixam cada usuário ler e gravar só as próprias linhas, com GRANT para authenticated. Assim, cada pessoa do RH tem o próprio controle de "lido".
- `src/components/NotificationsBell.tsx`: um Popover que busca os 30 avisos mais recentes com o nome do candidato e cruza com as leituras do usuário. O número vem dos avisos não lidos dos últimos 30 dias.
- Os rótulos de cada evento ficam em um mapa em `src/lib/notification-labels.ts`, com um teste simples do mapeamento.
- Atualização ao vivo pelo skill cloud-realtime (gatilho de aviso em notifications); se não for possível, a lista é recarregada a cada 60 s.
- `AppTopbar.tsx` troca o botão estático do sino pelo novo componente.
