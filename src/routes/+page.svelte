<script>
import { onMount } from 'svelte';
import { Chessground } from 'chessground';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';

let board = null;
let chess = null;
let fen = 'start';
let currentPosition = { fen: 'start', moves: [] };
let openingData = null;
let boardElement;
let selectedMoveIndex = -1;
let showVariations = false;
let repertoireName = 'My Repertoire';
let repertoireNotes = '';
let selectedSquare = null;
let legalMoves = new Map();
let boardOrientation = 'white'; // 'white' or 'black'
let repertoireColor = 'white'; // 'white' or 'black' - which side we're building repertoire for
let hoveredMove = null; // Track hovered move for arrows

// Enhanced move tree structure
let moveTree = {
  id: 'root',
  fen: 'start',
  moves: [],
  notes: '',
  variations: []
};

// Full move history system
let fullMoveHistory = [];
let currentHistoryIndex = -1; // -1 means at the starting position
let currentVariationPath = []; // Array of move indices and variation indices to track current path

// Current position in the tree
let currentNode = moveTree;
let currentPath = []; // Array of indices to track current position in tree

// Repertoire management
let repertoires = [
  { id: 'white-default', name: 'White Repertoire', color: 'white', notes: '', moveTree: { fen: 'start', moves: [] }, fullHistory: [], currentHistoryIndex: -1, currentVariationPath: [] },
  { id: 'black-default', name: 'Black Repertoire', color: 'black', notes: '', moveTree: { fen: 'start', moves: [] }, fullHistory: [], currentHistoryIndex: -1, currentVariationPath: [] }
];
let selectedRepertoireId = 'white-default';
let showRepertoireModal = false;

onMount(async () => {
  const { Chess } = await import('chess.js');
  chess = new Chess();

  // Load saved repertoires from localStorage
  loadRepertoires();

  board = Chessground(boardElement, {
    fen: 'start',
    movable: {
      free: false,
      color: 'both',
      dests: getLegalMoves()
    },
    orientation: boardOrientation, // Pass orientation
    drawable: {
      enabled: true,
      visible: true,
      defaultSnapToValidMove: true,
      eraseOnClick: false,
      shapes: []
    },
    events: {
      move: (orig, dest, piece) => {
        // Handle pawn promotion
        let promotion = 'q'; // Default to queen
        if (piece === 'p' && (dest[1] === '8' || dest[1] === '1')) {
          // Pawn reaching the last rank - promote to queen
          promotion = 'q';
        }
        
        const move = chess.move({ from: orig, to: dest, promotion });
        if (move) {
          fen = chess.fen();
          addMoveToTree(orig, dest, move.san);
          selectedSquare = null;
          legalMoves = getLegalMoves();
          updateBoard();
          fetchLichessOpening(); // Update opening explorer after move
        }
      },
      select: (key) => {
        handleSquareSelect(key);
      }
    }
  });
  
  // Initialize legal moves
  legalMoves = getLegalMoves();
  
  // Add keyboard event listener for Escape key and flip board
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selectedSquare) {
      selectedSquare = null;
      board.set({ movable: { dests: getLegalMoves() } });
    }
    if (e.key === 'f' || e.key === 'F') {
      toggleBoardOrientation();
    }
    if (e.key === 'b' || e.key === 'B') {
      toggleRepertoireColor();
    }
    // Arrow key navigation
    if (e.key === 'ArrowLeft') {
      goBackOneMove();
    }
    if (e.key === 'ArrowRight') {
      goForwardOneMove();
    }
    // Jump to beginning/end
    if (e.key === 'Home') {
      goToStart();
    }
    if (e.key === 'End') {
      goToEnd();
    }
  });
});

function getLegalMoves() {
  if (!chess) return new Map();
  
  const moves = chess.moves({ verbose: true });
  const legalMovesMap = new Map();
  
  moves.forEach(move => {
    if (!legalMovesMap.has(move.from)) {
      legalMovesMap.set(move.from, []);
    }
    legalMovesMap.get(move.from).push(move.to);
  });
  
  return legalMovesMap;
}

function handleSquareSelect(key) {
  if (!key) {
    selectedSquare = null;
    board.set({ movable: { dests: getLegalMoves() } });
    return;
  }
  
  // If no square is selected, select this square if it has a piece and legal moves
  if (!selectedSquare) {
    const piece = chess.get(key);
    if (piece && legalMoves.has(key)) {
      selectedSquare = key;
      // Highlight only legal destinations for this piece
      const dests = new Map();
      dests.set(key, legalMoves.get(key));
      board.set({ movable: { dests } });
    }
  } else {
    // If a square is already selected, try to make a move
    if (legalMoves.has(selectedSquare) && legalMoves.get(selectedSquare).includes(key)) {
      // This is a valid move, let Chessground handle it
      board.move(selectedSquare, key);
    } else {
      // Invalid move or selecting a different piece
      const piece = chess.get(key);
      if (piece && legalMoves.has(key)) {
        selectedSquare = key;
        const dests = new Map();
        dests.set(key, legalMoves.get(key));
        board.set({ movable: { dests } });
      } else {
        // Clicked on empty square or invalid piece - clear selection
        selectedSquare = null;
        board.set({ movable: { dests: getLegalMoves() } });
      }
    }
  }
}

function addMoveToTree(from, to, san) {
  const newMove = {
    id: Date.now().toString(),
    from,
    to,
    san,
    fen,
    notes: '',
    moves: [], // Ensure every move node has a moves array
    variations: []
  };
  
  // Ensure currentNode has a moves array
  if (!currentNode.moves) {
    currentNode.moves = [];
  }
  
  // Add move to current node in the tree
  currentNode.moves.push(newMove);
  
  // Update current position to point to this new move
  currentPath.push(currentNode.moves.length - 1);
  currentNode = newMove;
  
  // Also update the linear currentPosition for backward compatibility
  currentPosition.moves.push(newMove);
  currentPosition = currentPosition; // trigger reactivity
  
  // Add to full history
  const historyEntry = {
    move: newMove,
    variationPath: [...currentVariationPath],
    treePath: [...currentPath],
    timestamp: Date.now()
  };
  
  // If we're not at the end of history, truncate it
  if (currentHistoryIndex < fullMoveHistory.length - 1) {
    fullMoveHistory = fullMoveHistory.slice(0, currentHistoryIndex + 1);
  }
  
  fullMoveHistory.push(historyEntry);
  currentHistoryIndex = fullMoveHistory.length - 1;
}

async function updateBoard() {
  if (board) {
    legalMoves = getLegalMoves();
    board.set({ 
      fen,
      movable: { 
        dests: selectedSquare ? new Map([[selectedSquare, legalMoves.get(selectedSquare) || []]]) : legalMoves
      }
    });
    // Always update opening explorer when board state changes
    fetchLichessOpening();
  }
}

async function goBackOneMove() {
  if (currentHistoryIndex <= 0) return; // Can't go back from starting position
  
  currentHistoryIndex--;
  await navigateToHistoryPosition();
}

async function goForwardOneMove() {
  if (currentHistoryIndex >= fullMoveHistory.length - 1) return; // Already at the end
  
  currentHistoryIndex++;
  await navigateToHistoryPosition();
}

async function navigateToHistoryPosition() {
  const { Chess } = await import('chess.js');
  chess = new Chess();
  
  // Clear current position
  currentPosition = { fen: 'start', moves: [] };
  
  // Replay moves up to the current history index
  for (let i = 0; i <= currentHistoryIndex; i++) {
    const historyEntry = fullMoveHistory[i];
    const move = chess.move(historyEntry.move);
    if (move) {
      currentPosition.moves.push(historyEntry.move);
    }
  }
  
  // Update current variation path
  if (currentHistoryIndex >= 0) {
    currentVariationPath = fullMoveHistory[currentHistoryIndex].variationPath;
  } else {
    currentVariationPath = [];
  }
  
  // Update FEN and board
  fen = chess.fen();
  selectedSquare = null;
  currentPosition = currentPosition; // trigger reactivity
  updateBoard();
}

async function goToStart() {
  currentHistoryIndex = -1;
  await navigateToHistoryPosition();
}

async function goToEnd() {
  currentHistoryIndex = fullMoveHistory.length - 1;
  await navigateToHistoryPosition();
}

function toggleBoardOrientation() {
  boardOrientation = boardOrientation === 'white' ? 'black' : 'white';

  if (board) {
    board.destroy();
    board = null;
  }

  // Clear board DOM
  boardElement.innerHTML = '';

  board = Chessground(boardElement, {
    fen: fen,
    orientation: boardOrientation,
    movable: {
      free: false,
      color: 'both',
      dests: getLegalMoves()
    },
    drawable: {
      enabled: true,
      visible: true,
      defaultSnapToValidMove: true,
      eraseOnClick: false,
      shapes: []
    },
    events: {
      move: (orig, dest, piece) => {
        let promotion = 'q';
        if (piece === 'p' && (dest[1] === '8' || dest[1] === '1')) {
          promotion = 'q';
        }

        const move = chess.move({ from: orig, to: dest, promotion });
        if (move) {
          fen = chess.fen();
          addMoveToTree(orig, dest, move.san);
          selectedSquare = null;
          legalMoves = getLegalMoves();
          updateBoard();
          fetchLichessOpening(); // Update opening explorer after move
        }
      },
      select: (key) => {
        handleSquareSelect(key);
      }
    }
  });

  legalMoves = getLegalMoves();

  board.redrawAll();
}

function toggleRepertoireColor() {
  repertoireColor = repertoireColor === 'white' ? 'black' : 'white';
  
  // Automatically flip board orientation to match repertoire color
  if (boardOrientation !== repertoireColor) {
    toggleBoardOrientation();
  }
}

async function goToPosition(targetFen) {
  const { Chess } = await import('chess.js');
  chess = new Chess(targetFen);
  fen = targetFen;
  selectedSquare = null;
  updateBoard();
}

async function addVariation(moveIndex) {
  // Reset to the position before this move
  const { Chess } = await import('chess.js');
  const tempChess = new Chess();
  
  // Replay moves up to the target position
  for (let i = 0; i < moveIndex; i++) {
    tempChess.move(currentPosition.moves[i]);
  }
  
  // Add variation
  currentPosition.moves[moveIndex].variations.push({
    id: Date.now().toString(),
    fen: tempChess.fen(),
    moves: [],
    notes: ''
  });
  
  currentPosition = currentPosition;
}

function addMoveNote(moveIndex, note) {
  currentPosition.moves[moveIndex].notes = note;
  currentPosition = currentPosition;
}

function saveRepertoire() {
  const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId);
  if (selectedRepertoire) {
    selectedRepertoire.moveTree = moveTree; // Save the complete tree
    selectedRepertoire.notes = repertoireNotes;
    selectedRepertoire.fullHistory = fullMoveHistory;
    selectedRepertoire.currentHistoryIndex = currentHistoryIndex;
    selectedRepertoire.currentVariationPath = currentVariationPath;
    selectedRepertoire.currentPath = currentPath; // Save current tree path
    saveRepertoires();
    alert('Repertoire saved!');
  }
}

function loadRepertoires() {
  const saved = localStorage.getItem('chessRepertoires');
  if (saved) {
    const savedRepertoires = JSON.parse(saved);
    repertoires = savedRepertoires;
  }
  
  // Load the selected repertoire
  loadSelectedRepertoire();
}

function saveRepertoires() {
  localStorage.setItem('chessRepertoires', JSON.stringify(repertoires));
}

async function loadSelectedRepertoire() {
  const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId);
  if (selectedRepertoire) {
    repertoireName = selectedRepertoire.name;
    repertoireNotes = selectedRepertoire.notes;
    repertoireColor = selectedRepertoire.color;
    
    // Load the complete tree structure
    moveTree = selectedRepertoire.moveTree || { id: 'root', fen: 'start', moves: [], notes: '', variations: [] };
    currentPath = selectedRepertoire.currentPath || [];
    
    // Ensure moveTree has proper structure
    if (!moveTree.moves) {
      moveTree.moves = [];
    }
    
    // Navigate to the current position in the tree
    currentNode = moveTree;
    for (let i = 0; i < currentPath.length; i++) {
      const moveIndex = currentPath[i];
      if (currentNode.moves && currentNode.moves[moveIndex]) {
        currentNode = currentNode.moves[moveIndex];
        // Ensure each node has proper structure
        if (!currentNode.moves) {
          currentNode.moves = [];
        }
      } else {
        // If path is invalid, reset to root
        currentPath = [];
        currentNode = moveTree;
        break;
      }
    }
    
    // Always start with a clean slate - no move history
    const { Chess } = await import('chess.js');
    chess = new Chess();
    fen = 'start';
    currentPosition = { fen: 'start', moves: [] };
    fullMoveHistory = [];
    currentHistoryIndex = -1;
    currentVariationPath = [];
    selectedSquare = null;
    
    updateBoard();
  }
}

function createNewRepertoire() {
  const name = prompt('Enter repertoire name:');
  if (!name) return;
  
  const color = prompt('Enter color (white/black):').toLowerCase();
  if (color !== 'white' && color !== 'black') {
    alert('Color must be "white" or "black"');
    return;
  }
  
  const newRepertoire = {
    id: Date.now().toString(),
    name: name,
    color: color,
    notes: '',
    moveTree: { id: 'root', fen: 'start', moves: [], notes: '', variations: [] },
    fullHistory: [],
    currentHistoryIndex: -1,
    currentVariationPath: [],
    currentPath: []
  };
  
  // Ensure the moveTree has proper structure
  if (!newRepertoire.moveTree.moves) {
    newRepertoire.moveTree.moves = [];
  }
  
  repertoires.push(newRepertoire);
  selectedRepertoireId = newRepertoire.id;
  saveRepertoires();
  loadSelectedRepertoire();
  
  alert(`New ${color} repertoire "${name}" created!`);
}

async function onRepertoireChange() {
  await loadSelectedRepertoire();
}

async function fetchLichessOpening() {
  const fenToQuery = fen === 'start' ? undefined : fen;
  const url = fenToQuery
    ? `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fenToQuery)}`
    : 'https://explorer.lichess.ovh/masters?fen=rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR%20w%20KQkq%20-%200%201';
  const res = await fetch(url);
  openingData = await res.json();
}

async function resetBoard() {
  const { Chess } = await import('chess.js');
  chess = new Chess();
  fen = 'start';
  currentPosition = { fen: 'start', moves: [] };
  selectedSquare = null;
  fullMoveHistory = []; // Clear history on reset
  currentHistoryIndex = -1;
  currentVariationPath = [];
  
  // Reset tree position
  currentNode = moveTree;
  currentPath = [];
  
  updateBoard();
}

async function makeMove(san) {
  const { Chess } = await import('chess.js');
  const move = chess.move(san);
  if (move) {
    fen = chess.fen();
    addMoveToTree(move.from, move.to, move.san);
    selectedSquare = null;
    legalMoves = getLegalMoves();
    updateBoard();
    clearMoveArrow(); // Clear any hover arrows when making a move
    await fetchLichessOpening(); // Update opening explorer after making a move
  }
}

function getMovePercents(move) {
  const total = move.white + move.black + move.draws;
  const whitePct = total ? Math.round((move.white / total) * 100) : 0;
  const drawPct = total ? Math.round((move.draws / total) * 100) : 0;
  const blackPct = total ? 100 - whitePct - drawPct : 0;
  return { total, whitePct, drawPct, blackPct };
}

async function showMoveArrow(move) {
  if (!board || !move) return;
  
  // Parse the move to get from and to squares
  const { Chess } = await import('chess.js');
  const tempChess = new Chess(fen === 'start' ? undefined : fen);
  const moveObj = tempChess.move(move.san);
  
  if (moveObj) {
    // Add arrow from origin to destination
    board.setShapes([{
      orig: moveObj.from,
      dest: moveObj.to,
      brush: 'blue'
    }]);
  }
}

function clearMoveArrow() {
  if (board) {
    board.setShapes([]);
  }
}

function displayRepertoire() {
  showRepertoireModal = true;
}

function closeRepertoireModal() {
  showRepertoireModal = false;
}

function goToMoveInRepertoire(moveIndex) {
  // Navigate to a specific move in the repertoire
  if (moveIndex < currentPosition.moves.length) {
    currentHistoryIndex = moveIndex;
    navigateToHistoryPosition();
  }
  closeRepertoireModal();
}

async function goToPositionInTree(treePath) {
  // Navigate to a specific position in the tree
  const { Chess } = await import('chess.js');
  chess = new Chess();
  
  // Clear current position
  currentPosition = { fen: 'start', moves: [] };
  
  // Navigate through the tree path
  let currentNode = moveTree;
  for (let i = 0; i < treePath.length; i++) {
    const moveIndex = treePath[i];
    if (currentNode.moves && currentNode.moves[moveIndex]) {
      const move = currentNode.moves[moveIndex];
      const chessMove = chess.move(move);
      if (chessMove) {
        currentPosition.moves.push(move);
      }
      currentNode = move;
    }
  }
  
  // Update current path and node
  currentPath = [...treePath];
  currentNode = currentNode;
  
  // Update FEN and board
  fen = chess.fen();
  selectedSquare = null;
  currentPosition = currentPosition; // trigger reactivity
  updateBoard();
  
  closeRepertoireModal();
}

function deleteVariation(treePath) {
  if (treePath.length === 0) {
    alert('Cannot delete the root position');
    return;
  }
  
  // Navigate to the parent of the move to be deleted
  let parentNode = moveTree;
  for (let i = 0; i < treePath.length - 1; i++) {
    const moveIndex = treePath[i];
    if (parentNode.moves && parentNode.moves[moveIndex]) {
      parentNode = parentNode.moves[moveIndex];
    }
  }
  
  // Remove the move from the parent's moves array
  const moveIndexToDelete = treePath[treePath.length - 1];
  if (parentNode.moves && parentNode.moves[moveIndexToDelete]) {
    parentNode.moves.splice(moveIndexToDelete, 1);
    
    // Update current path if we're deleting the current position or a parent
    if (treePath.length <= currentPath.length) {
      const isCurrentPathAffected = treePath.every((path, index) => currentPath[index] === path);
      if (isCurrentPathAffected) {
        // Reset to root if current position is being deleted
        currentPath = [];
        currentNode = moveTree;
        resetBoard();
      }
    }
    
    // Trigger reactivity
    moveTree = moveTree;
    currentPosition = currentPosition;
    
    alert('Variation deleted successfully!');
  }
}

function renderMoveTree(node, depth = 0, parentPath = []) {
  if (!node.moves || node.moves.length === 0) {
    return [];
  }
  
  return node.moves.map((move, index) => {
    const currentPath = [...parentPath, index];
    return {
      move,
      depth,
      index,
      path: currentPath,
      children: renderMoveTree(move, depth + 1, currentPath)
    };
  });
}
</script>

<div class="container">
  <h1>Chess Repertoire Builder</h1>
  
  <div class="controls">
    <div class="repertoire-selector">
      <label for="repertoire-select">Select Repertoire:</label>
      <select 
        id="repertoire-select"
        bind:value={selectedRepertoireId} 
        on:change={onRepertoireChange}
        class="repertoire-dropdown"
      >
        {#each repertoires as repertoire}
          <option value={repertoire.id}>
            {repertoire.name} ({repertoire.color})
          </option>
        {/each}
      </select>
    </div>
    <button on:click={createNewRepertoire} class="btn btn-success">Create New Repertoire</button>
    <button on:click={saveRepertoire} class="btn btn-primary">Save Repertoire</button>
    <button on:click={resetBoard} class="btn btn-warning">Reset Board</button>
    <button on:click={fetchLichessOpening} class="btn btn-info">Show Lichess Data</button>
    <button on:click={displayRepertoire} class="btn btn-secondary">Display Repertoire</button>
    <button on:click={toggleRepertoireColor} class="btn btn-repertoire">
      {repertoireColor === 'white' ? 'White' : 'Black'} Repertoire
    </button>
  </div>

  <div class="main-content-3col">
    <div class="notes-section">
      <h3>Repertoire Notes</h3>
      <textarea 
        bind:value={repertoireNotes} 
        placeholder="Add general notes about this repertoire..."
        class="notes-textarea"
      ></textarea>
    </div>
    <div class="board-section centered">
      <div bind:this={boardElement} class="chess-board cg-board"></div>
      <div class="position-info">
        <p><strong>Current FEN:</strong> {fen}</p>
        <p><strong>Moves played:</strong> {currentPosition.moves.length}</p>
        <p><strong>Current Orientation:</strong> {boardOrientation === 'white' ? 'White' : 'Black'}</p>
        <p><strong>Repertoire Color:</strong> {repertoireColor === 'white' ? 'White' : 'Black'}</p>
        <p><strong>History Position:</strong> {currentHistoryIndex + 1} / {fullMoveHistory.length + 1}</p>
        {#if selectedSquare}
          <p><strong>Selected:</strong> {selectedSquare}</p>
        {/if}
        <div class="move-instructions">
          <p><strong>How to move:</strong></p>
          <ul>
            <li>Drag and drop pieces</li>
            <li>Click a piece, then click destination</li>
            <li>Click any square to deselect</li>
            <li>Press Escape to clear selection</li>
            <li>Press F to flip board</li>
            <li>Press B to toggle repertoire color</li>
            <li>Press ← to go back one move</li>
            <li>Press → to go forward one move</li>
            <li>Press Home to go to start</li>
            <li>Press End to go to end</li>
          </ul>
        </div>
      </div>
    </div>
    <div class="explorer-section">
      <h3>Opening Explorer</h3>
      {#if openingData}
        <div class="opening-explorer">
          <div class="opening-stats-compact">
            <div class="stat-compact">
              <span class="stat-label">Total:</span>
              <span class="stat-value">{openingData.white + openingData.black + openingData.draws}</span>
            </div>
          </div>
          {#if openingData.moves && openingData.moves.length > 0}
            <div class="moves-rows">
              {#each openingData.moves.slice(0, 10) as move (move.san)}
                {#if move}
                  <div class="move-row" 
                       on:click={() => makeMove(move.san)}
                       on:mouseenter={() => showMoveArrow(move)}
                       on:mouseleave={() => clearMoveArrow()}>
                    <span class="move-san-compact">{move.san}</span>
                    <span class="move-games-compact">{getMovePercents(move).total.toLocaleString()}</span>
                    <div class="bar-container">
                      <div class="bar-white" style="width: {getMovePercents(move).whitePct}%;"></div>
                      <div class="bar-draw" style="width: {getMovePercents(move).drawPct}%; left: {getMovePercents(move).whitePct}%;"></div>
                      <div class="bar-black" style="width: {getMovePercents(move).blackPct}%; left: {getMovePercents(move).whitePct + getMovePercents(move).drawPct}%;"></div>
                      <div class="bar-labels">
                        <span class="bar-label bar-label-white" style="left:0;width:{getMovePercents(move).whitePct}%;">{getMovePercents(move).whitePct}%</span>
                        {#if getMovePercents(move).drawPct > 0}
                          <span class="bar-label bar-label-draw" style="left:{getMovePercents(move).whitePct}%;width:{getMovePercents(move).drawPct}%;">{getMovePercents(move).drawPct}%</span>
                        {/if}
                        <span class="bar-label bar-label-black" style="left:{getMovePercents(move).whitePct + getMovePercents(move).drawPct}%;width:{getMovePercents(move).blackPct}%;">{getMovePercents(move).blackPct}%</span>
                      </div>
                    </div>
                  </div>
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      {:else}
        <div class="explorer-placeholder">
          <p>Click "Show Lichess Data" to see opening statistics</p>
        </div>
      {/if}
      <h3>Move History</h3>
      <div class="move-history">
        {#each currentPosition.moves as move, i}
          <span class="move-history-item">
            {#if i % 2 === 0}
              <span class="move-number">{Math.floor(i/2) + 1}.</span>
            {/if}
            <span class="move-san-history">{move.san}</span>
          </span>
        {/each}
      </div>
    </div>
  </div>

  {#if showRepertoireModal}
    <div class="modal-overlay" on:click={closeRepertoireModal}>
      <div class="modal-content" on:click|stopPropagation>
        <div class="modal-header">
          <h2>Repertoire: {repertoireName}</h2>
          <button on:click={closeRepertoireModal} class="close-button">&times;</button>
        </div>
        
        <div class="modal-body">
          <div class="repertoire-tree">
            <h3>Move Tree</h3>
            {#if !moveTree.moves || moveTree.moves.length === 0}
              <p class="empty-repertoire">No moves in this repertoire yet.</p>
            {:else}
              <div class="move-tree-container">
                {#each renderMoveTree(moveTree) as treeNode}
                  <div class="move-tree-item" style="margin-left: {treeNode.depth * 20}px;">
                    <div class="move-item">
                      <span class="move-number">{treeNode.index + 1}.</span>
                      <span class="move-san">{treeNode.move.san}</span>
                      {#if treeNode.move.notes}
                        <span class="move-notes">({treeNode.move.notes})</span>
                      {/if}
                      <div class="move-actions">
                        <button 
                          class="btn btn-small btn-danger" 
                          on:click|stopPropagation={() => deleteVariation(treeNode.path)}
                          title="Delete this variation"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    {#if treeNode.children && treeNode.children.length > 0}
                      {#each treeNode.children as childNode}
                        <div class="move-tree-item" style="margin-left: 20px;">
                          <div class="move-item variation">
                            <span class="move-number">({childNode.index + 1})</span>
                            <span class="move-san">{childNode.move.san}</span>
                            {#if childNode.move.notes}
                              <span class="move-notes">({childNode.move.notes})</span>
                            {/if}
                            <div class="move-actions">
                              <button 
                                class="btn btn-small btn-danger" 
                                on:click|stopPropagation={() => deleteVariation(childNode.path)}
                                title="Delete this variation"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        </div>
                      {/each}
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
          </div>
          
          <div class="repertoire-notes">
            <h3>Repertoire Notes</h3>
            <textarea bind:value={repertoireNotes} class="notes-textarea" placeholder="Add notes about this repertoire..."></textarea>
          </div>
        </div>
        
        <div class="modal-footer">
          <button on:click={saveRepertoire} class="btn btn-primary">Save Repertoire</button>
          <button on:click={closeRepertoireModal} class="btn btn-secondary">Close</button>
        </div>
      </div>
    </div>
  {/if}

</div>

<style>
  .container {
    max-width: 1200px;
    margin: 0 auto;
    padding: 20px;
  }

  .controls {
    margin-bottom: 20px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    align-items: center;
  }

  .repertoire-selector {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .repertoire-selector label {
    font-size: 12px;
    font-weight: bold;
    color: #495057;
  }

  .repertoire-dropdown {
    padding: 8px 12px;
    border: 1px solid #ddd;
    border-radius: 4px;
    font-size: 14px;
    background: white;
    min-width: 200px;
  }

  .btn {
    padding: 8px 16px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
  }

  .btn-primary { background-color: #007bff; color: white; }
  .btn-secondary { background-color: #6c757d; color: white; }
  .btn-warning { background-color: #ffc107; color: black; }
  .btn-info { background-color: #17a2b8; color: white; }
  .btn-success { background-color: #28a745; color: white; }
  .btn-danger { background-color: #dc3545; color: white; }
  .btn-small { padding: 4px 8px; font-size: 12px; }
  .btn-orientation { background-color: #28a745; color: white; }
  .btn-repertoire { background-color: #6f42c1; color: white; }

  .main-content-3col {
    display: grid;
    grid-template-columns: 1fr 420px 1.2fr;
    gap: 30px;
    align-items: flex-start;
    margin-top: 30px;
  }
  .notes-section {
    background: #f8f9fa;
    padding: 20px;
    border-radius: 8px;
    min-width: 220px;
    max-width: 320px;
    height: fit-content;
  }
  .explorer-section {
    background: #f8f9fa;
    padding: 20px;
    border-radius: 8px;
    min-width: 260px;
    max-width: 400px;
    height: fit-content;
  }
  .centered {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
  }

  .board-section {
    /* now handled by .centered */
  }

  .chess-board {
    width: 400px;
    height: 400px;
    margin-bottom: 20px;
  }

  .position-info {
    text-align: center;
    font-size: 14px;
  }

  .move-instructions {
    margin-top: 15px;
    text-align: left;
    background: #f8f9fa;
    padding: 10px;
    border-radius: 4px;
  }

  .move-instructions ul {
    margin: 5px 0;
    padding-left: 20px;
  }

  .move-instructions li {
    margin: 2px 0;
    font-size: 12px;
  }

  .repertoire-section {
    background: #f8f9fa;
    padding: 20px;
    border-radius: 8px;
  }

  .repertoire-name {
    padding: 8px;
    border: 1px solid #ddd;
    border-radius: 4px;
    font-size: 16px;
  }

  .notes-textarea {
    width: 100%;
    height: 100px;
    padding: 10px;
    border: 1px solid #ddd;
    border-radius: 4px;
    resize: vertical;
  }

  .move-tree {
    max-height: 400px;
    overflow-y: auto;
  }

  .move-item {
    padding: 10px;
    border: 1px solid #ddd;
    margin-bottom: 5px;
    border-radius: 4px;
    background: white;
  }

  .move-item.selected {
    border-color: #007bff;
    background: #e3f2fd;
  }

  .move-number {
    font-weight: bold;
    margin-right: 10px;
  }

  .move-san {
    font-family: monospace;
    font-size: 16px;
  }

  .move-actions {
    float: right;
    display: flex;
    gap: 5px;
  }

  .move-notes {
    margin-top: 5px;
    font-size: 12px;
    color: #666;
  }

  .variations {
    margin-top: 5px;
  }

  .variation-item {
    font-size: 12px;
    color: #666;
    margin-left: 20px;
  }

  .move-editor {
    margin-top: 20px;
    padding: 15px;
    background: white;
    border-radius: 4px;
    border: 1px solid #ddd;
  }

  .move-notes-input {
    width: 100%;
    height: 80px;
    padding: 8px;
    border: 1px solid #ddd;
    border-radius: 4px;
    resize: vertical;
    margin-bottom: 10px;
  }

  .opening-explorer {
    background: white;
    border: 1px solid #ddd;
    border-radius: 4px;
    padding: 8px;
    margin-bottom: 10px;
  }

  .opening-stats-compact {
    display: flex;
    justify-content: space-between;
    margin-bottom: 8px;
    padding: 4px;
    background: #f8f9fa;
    border-radius: 4px;
  }

  .stat-compact {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }

  .stat-compact .stat-label {
    font-size: 10px;
    color: #6c757d;
    font-weight: normal;
  }

  .stat-compact .stat-value {
    font-size: 14px;
    font-weight: bold;
    color: #007bff;
  }

  .moves-compact {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }

  .move-compact {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background: #f8f9fa;
    border: 1px solid #e9ecef;
    border-radius: 4px;
    cursor: pointer;
    transition: background-color 0.2s;
  }

  .move-compact:hover {
    background: #e9ecef;
  }

  .move-san-compact {
    font-family: monospace;
    font-size: 14px;
    font-weight: bold;
  }

  .move-freq-compact {
    font-size: 12px;
    color: #28a745;
    font-weight: bold;
  }

  .move-games-compact {
    font-size: 10px;
    color: #6c757d;
  }

  .explorer-placeholder {
    text-align: center;
    padding: 20px;
    color: #6c757d;
    background: #f8f9fa;
    border-radius: 4px;
  }

  .move-history {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px;
    background: #f8f9fa;
    border-radius: 4px;
    font-family: monospace;
  }

  .move-history-item {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .move-number {
    font-weight: bold;
    color: #495057;
  }

  .move-san-history {
    font-size: 14px;
  }

  .moves-rows {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .move-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 3px 0;
    border-bottom: 1px solid #f0f0f0;
    cursor: pointer;
    font-size: 12px;
  }
  .move-row:last-child {
    border-bottom: none;
  }
  .move-san-compact {
    width: 36px;
    font-family: monospace;
    font-weight: bold;
    color: #fff;
    background: #333;
    border-radius: 3px;
    text-align: center;
    padding: 2px 0;
    margin-right: 4px;
  }
  .move-games-compact {
    width: 80px;
    color: #888;
    font-size: 10px;
    text-align: right;
    margin-right: 8px;
  }
  .move-pct-compact {
    width: 36px;
    color: #888;
    font-size: 12px;
    text-align: right;
    margin-right: 8px;
  }
  .bar-container {
    position: relative;
    flex: 1;
    height: 16px;
    background: #d6d8db;
    border: 1px solid #bfc2c7;
    border-radius: 4px;
    overflow: hidden;
    display: flex;
    align-items: center;
    min-width: 120px;
    margin-left: 8px;
  }
  .bar-white {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    background: #fff;
    z-index: 1;
  }
  .bar-draw {
    position: absolute;
    top: 0;
    height: 100%;
    background: #bbb;
    z-index: 2;
  }
  .bar-black {
    position: absolute;
    top: 0;
    height: 100%;
    background: #222;
    z-index: 3;
  }
  .bar-labels {
    position: absolute;
    width: 100%;
    top: 0;
    left: 0;
    height: 100%;
    pointer-events: none;
    z-index: 4;
  }
  .bar-label {
    position: absolute;
    top: 0;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: bold;
    text-align: center;
    font-size: 10px;
    pointer-events: none;
    overflow: hidden;
  }
  .bar-label-white {
    color: #222;
  }
  .bar-label-draw {
    color: #222;
  }
  .bar-label-black {
    color: #fff;
  }

  .modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.6);
    display: flex;
    justify-content: center;
    align-items: center;
    z-index: 1000;
  }

  .modal-content {
    background: white;
    border-radius: 8px;
    width: 80%;
    max-width: 800px;
    max-height: 90%;
    display: flex;
    flex-direction: column;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
    position: relative;
  }

  .modal-header {
    padding: 20px 20px 0 20px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .modal-header h2 {
    margin: 0;
    color: #333;
  }

  .close-button {
    background: #eee;
    border: none;
    border-radius: 50%;
    width: 30px;
    height: 30px;
    display: flex;
    justify-content: center;
    align-items: center;
    font-size: 20px;
    cursor: pointer;
    color: #333;
    transition: background-color 0.2s;
  }

  .close-button:hover {
    background: #ddd;
  }

  .modal-body {
    padding: 20px;
    flex-grow: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .repertoire-tree h3 {
    margin-top: 0;
    margin-bottom: 15px;
    color: #333;
  }

  .empty-repertoire {
    color: #666;
    font-style: italic;
    text-align: center;
    padding: 20px;
  }

  .move-tree-container {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .move-tree-item {
    display: flex;
    flex-direction: column;
  }

  .move-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px;
    background: #f8f9fa;
    border: 1px solid #e9ecef;
    border-radius: 4px;
    cursor: pointer;
    transition: background-color 0.2s;
  }

  .move-item:hover {
    background: #e9ecef;
  }

  .move-item .move-number {
    font-weight: bold;
    color: #495057;
    min-width: 30px;
  }

  .move-item .move-san {
    font-family: monospace;
    font-size: 16px;
    font-weight: bold;
    color: #333;
  }

  .move-item .move-notes {
    font-size: 12px;
    color: #666;
    font-style: italic;
  }

  .move-item.variation {
    background: #f0f8ff; /* A light blue background for variations */
    border: 1px solid #cce5ff;
    margin-left: 20px; /* Indent variations */
  }

  .move-actions {
    margin-left: auto;
    display: flex;
    gap: 4px;
  }

  .move-item .btn-danger {
    padding: 2px 6px;
    font-size: 10px;
    border-radius: 3px;
    min-width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .move-item .btn-danger:hover {
    background-color: #c82333;
  }

  .repertoire-notes h3 {
    margin-top: 0;
    margin-bottom: 10px;
    color: #333;
  }

  .modal-footer {
    padding: 20px;
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    border-top: 1px solid #eee;
  }

  @media (max-width: 768px) {
    .main-content-3col {
      grid-template-columns: 1fr;
    }
    .notes-section, .explorer-section {
      max-width: 100%;
      min-width: 0;
      margin-bottom: 20px;
    }
    .chess-board {
      width: 300px;
      height: 300px;
    }
    .modal-content {
      width: 90%;
      padding: 15px;
    }
  }
</style>
