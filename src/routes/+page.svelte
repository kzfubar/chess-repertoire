<script>
  import { onMount } from 'svelte';
  import { Chessground } from 'chessground';
  import 'chessground/assets/chessground.base.css';
  import 'chessground/assets/chessground.brown.css';
  
  let board = null;
  let chess = null;
  let fen = 'start';
  let boardElement;
  let selectedSquare = null;
  let legalMoves = new Map();
  let boardOrientation = 'white';
  
  let repertoireColor = 'white';
  let repertoireName = 'My Repertoire';
  let repertoireNotes = '';
  let hoveredMove = null;
  let openingData = null;
  
  let moveTree = {
    id: 'root',
    fen: 'start',
    moves: [],
    notes: '',
    variations: []
  };
  
  let fullMoveHistory = [];
  let currentHistoryIndex = -1;
  let currentPath = [];
  let currentNode = moveTree;
  
  let repertoires = [];
  
  let selectedRepertoireId = null;
  let showRepertoireModal = false;
  let saveStatus = '';
  let isLoading = false;
  let selectedNode = null;
  
  onMount(async () => {
    const { Chess } = await import('chess.js');
    chess = new Chess();
    await loadRepertoires();
    initializeBoard();
    document.addEventListener('keydown', handleKeydown);
    
    return () => {
      document.removeEventListener('keydown', handleKeydown);
      if (board) {
        board.destroy();
      }
    };
  });
  
  function initializeBoard() {
    if (board) {
      board.destroy();
      board = null;
    }
    boardElement.innerHTML = '';
  
    board = Chessground(boardElement, {
      fen,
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
        move: handleBoardMove,
        select: handleSquareSelect
      }
    });
    legalMoves = getLegalMoves();
    board.redrawAll();
  }
  
  function handleBoardMove(orig, dest, piece) {
    const move = chess.move({ from: orig, to: dest, promotion: 'q' });
    if (move) {
      fen = chess.fen();
      addMoveToTree(orig, dest, move.san);
      selectedSquare = null;
      legalMoves = getLegalMoves();
      updateBoard();
    }
  }
  
  function getLegalMoves() {
    if (!chess) return new Map();
    const moves = chess.moves({ verbose: true });
    const map = new Map();
    for (const move of moves) {
      if (!map.has(move.from)) map.set(move.from, []);
      map.get(move.from).push(move.to);
    }
    return map;
  }
  
  function handleSquareSelect(key) {
    if (!key) {
      selectedSquare = null;
      board.set({ movable: { dests: getLegalMoves() } });
      return;
    }
    const piece = chess.get(key);
    if (!selectedSquare) {
      if (piece && legalMoves.has(key)) {
        selectedSquare = key;
        const dests = new Map();
        dests.set(key, legalMoves.get(key));
        board.set({ movable: { dests } });
      }
    } else {
      if (legalMoves.has(selectedSquare) && legalMoves.get(selectedSquare).includes(key)) {
        board.move(selectedSquare, key);
      } else if (piece && legalMoves.has(key)) {
        selectedSquare = key;
        const dests = new Map();
        dests.set(key, legalMoves.get(key));
        board.set({ movable: { dests } });
      } else {
        selectedSquare = null;
        board.set({ movable: { dests: getLegalMoves() } });
      }
    }
  }
  
  function addMoveToTree(from, to, san) {
    const newMove = {
      id: Date.now().toString(), from, to, san, fen, notes: '', moves: [], variations: []
    };
    if (!currentNode.moves) currentNode.moves = [];
    currentNode.moves.push(newMove);
    currentPath.push(currentNode.moves.length - 1);
    currentNode = newMove;
  
    fullMoveHistory = fullMoveHistory.slice(0, currentHistoryIndex + 1);
    fullMoveHistory.push({ 
      move: newMove, 
      treePath: [...currentPath], 
      timestamp: Date.now(),
      isRepertoireMove: false // This is a new move made during analysis
    });
    currentHistoryIndex = fullMoveHistory.length - 1;
  }
  
  function updateBoard() {
    if (board) {
      legalMoves = getLegalMoves();
      board.set({ 
        fen,
        movable: { dests: selectedSquare ? new Map([[selectedSquare, legalMoves.get(selectedSquare) || []]]) : legalMoves }
      });
    }
  }
  
  function handleKeydown(e) {
    switch (e.key) {
      case 'Escape':
        if (selectedSquare) {
          selectedSquare = null;
          board.set({ movable: { dests: getLegalMoves() } });
        }
        break;
      case 'f': case 'F':
        toggleBoardOrientation();
        break;
      case 'b': case 'B':
        toggleRepertoireColor();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        goBackOneMove();
        break;
      case 'ArrowRight':
        e.preventDefault();
        goForwardOneMove();
        break;
      case 'ArrowUp':
        e.preventDefault();
        goToStart();
        break;
      case 'ArrowDown':
        e.preventDefault();
        goToEnd();
        break;
    }
  }
  
  function toggleBoardOrientation() {
    boardOrientation = boardOrientation === 'white' ? 'black' : 'white';
    initializeBoard();
  }
  
  function toggleRepertoireColor() {
    repertoireColor = repertoireColor === 'white' ? 'black' : 'white';
    if (boardOrientation !== repertoireColor) toggleBoardOrientation();
  }
  
  async function goBackOneMove() {
    if (currentHistoryIndex <= -1) return;
    currentHistoryIndex--;
    await navigateToHistoryPosition();
  }
  
  async function goForwardOneMove() {
    if (currentHistoryIndex >= fullMoveHistory.length - 1) return;
    currentHistoryIndex++;
    await navigateToHistoryPosition();
  }
  
  async function goToStart() {
    currentHistoryIndex = -1;
    await navigateToHistoryPosition();
  }
  
  async function goToEnd() {
    currentHistoryIndex = fullMoveHistory.length - 1;
    await navigateToHistoryPosition();
  }
  
  async function navigateToHistoryPosition() {
    const { Chess } = await import('chess.js');
    chess = new Chess();
    
    // Reset to root
    currentNode = moveTree;
    currentPath = [];
    
    // Navigate through the move history and update currentNode and currentPath
    for (let i = 0; i <= currentHistoryIndex; i++) {
      const historyEntry = fullMoveHistory[i];
      chess.move(historyEntry.move);
      
      // Update currentNode and currentPath based on the tree path
      if (historyEntry.treePath) {
        currentPath = [...historyEntry.treePath];
        currentNode = navigateToNode(moveTree, currentPath);
      }
    }
    
    fen = chess.fen();
    selectedSquare = null;
    updateBoard();
  }

  async function navigateToHistoryMove(moveIndex) {
    if (moveIndex < -1 || moveIndex >= fullMoveHistory.length) {
      return; // Invalid index
    }
    
    currentHistoryIndex = moveIndex;
    await navigateToHistoryPosition();
  }

  function navigateToNode(node, path) {
    let current = node;
    for (const index of path) {
      if (current.moves && current.moves[index]) {
        current = current.moves[index];
      } else {
        break;
      }
    }
    return current;
  }
  
  async function loadRepertoires() {
    try {
      const response = await fetch('/api/repertoires');
      if (response.ok) {
        const loadedRepertoires = await response.json();
        if (Array.isArray(loadedRepertoires)) {
          repertoires = loadedRepertoires;
          // Select the first available repertoire
          if (repertoires.length > 0 && !selectedRepertoireId) {
            selectedRepertoireId = repertoires[0].id;
            await onRepertoireChange();
          }
        } else {
          console.error('Invalid response format:', loadedRepertoires);
          repertoires = [];
        }
      } else {
        console.error('Failed to load repertoires:', response.status);
        repertoires = [];
      }
    } catch (error) {
      console.error('Error loading repertoires:', error);
      repertoires = [];
    }
  }

  // Add missing function definitions
  async function onRepertoireChange() {
    if (!selectedRepertoireId) {
      // No repertoire selected, reset to initial state
      repertoireColor = 'white';
      repertoireName = '';
      repertoireNotes = '';
      moveTree = { fen: 'start', moves: [] };
      fullMoveHistory = [];
      currentHistoryIndex = -1;
      currentPath = [];
      currentNode = moveTree;
      
      // Reset board to starting position
      const { Chess } = await import('chess.js');
      chess = new Chess();
      fen = 'start';
      selectedSquare = null;
      initializeBoard();
      return;
    }
    
    const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId);
    if (selectedRepertoire) {
      repertoireColor = selectedRepertoire.color;
      repertoireName = selectedRepertoire.name;
      repertoireNotes = selectedRepertoire.notes;
      moveTree = selectedRepertoire.moveTree;
      fullMoveHistory = selectedRepertoire.fullHistory;
      
      // Mark all existing moves as repertoire moves
      fullMoveHistory = fullMoveHistory.map(entry => ({
        ...entry,
        isRepertoireMove: true
      }));
      
      // Always start at the beginning when loading a repertoire
      currentHistoryIndex = -1;
      currentPath = [];
      currentNode = moveTree;
      
      // Reset board to starting position
      const { Chess } = await import('chess.js');
      chess = new Chess();
      fen = 'start';
      selectedSquare = null;
      initializeBoard();
    }
  }

  function createNewRepertoire() {
    const newId = `repertoire-${Date.now()}`;
    const newRepertoire = {
      id: newId,
      name: `New Repertoire ${repertoires.length + 1}`,
      color: 'white',
      notes: '',
      moveTree: { fen: 'start', moves: [] },
      fullHistory: [],
      currentHistoryIndex: -1,
      currentPath: []
    };
    repertoires = [...repertoires, newRepertoire];
    selectedRepertoireId = newId;
    onRepertoireChange();
  }

  async function saveRepertoire() {
    if (!selectedRepertoireId) {
      // No repertoire selected, create a new one
      createNewRepertoire();
      // Wait a moment for the new repertoire to be created
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId);
    if (selectedRepertoire) {
      // Mark all current moves as repertoire moves before saving
      const updatedFullHistory = fullMoveHistory.map(entry => ({
        ...entry,
        isRepertoireMove: true
      }));
      
      // Update the repertoire data
      selectedRepertoire.name = repertoireName;
      selectedRepertoire.color = repertoireColor;
      selectedRepertoire.notes = repertoireNotes;
      selectedRepertoire.moveTree = moveTree;
      selectedRepertoire.fullHistory = updatedFullHistory;
      selectedRepertoire.currentHistoryIndex = currentHistoryIndex;
      selectedRepertoire.currentPath = currentPath;
      
      // Update the local fullMoveHistory to reflect the changes
      fullMoveHistory = updatedFullHistory;
      
      try {
        isLoading = true;
        saveStatus = 'Saving...';
        const response = await fetch('/api/repertoires', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(selectedRepertoire)
        });
        
        if (response.ok) {
          const result = await response.json();
          saveStatus = 'Saved successfully!';
          console.log('Repertoire saved successfully:', result);
          
          // Clear status after 3 seconds
          setTimeout(() => {
            saveStatus = '';
          }, 3000);
        } else {
          console.error('Failed to save repertoire:', response.status);
          const error = await response.json();
          console.error('Error details:', error);
          saveStatus = 'Save failed!';
        }
              } catch (error) {
          console.error('Error saving repertoire:', error);
          saveStatus = 'Save failed!';
        } finally {
          isLoading = false;
        }
    }
  }

  async function deleteRepertoire(repertoireId) {
    if (!confirm('Are you sure you want to delete this repertoire? This action cannot be undone.')) {
      return;
    }
    
    try {
      const response = await fetch('/api/repertoires', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: repertoireId })
      });
      
      if (response.ok) {
        // Remove from local array
        repertoires = repertoires.filter(r => r.id !== repertoireId);
        
        // If the deleted repertoire was selected, select the first available one
        if (selectedRepertoireId === repertoireId) {
          if (repertoires.length > 0) {
            selectedRepertoireId = repertoires[0].id;
            await onRepertoireChange();
          } else {
            // No repertoires left, reset to initial state
            selectedRepertoireId = null;
            repertoireColor = 'white';
            repertoireName = '';
            repertoireNotes = '';
            moveTree = { fen: 'start', moves: [] };
            fullMoveHistory = [];
            currentHistoryIndex = -1;
            currentPath = [];
            currentNode = moveTree;
            
            // Reset board to starting position
            const { Chess } = await import('chess.js');
            chess = new Chess();
            fen = 'start';
            selectedSquare = null;
            initializeBoard();
          }
        }
      } else {
        console.error('Failed to delete repertoire:', response.status);
      }
    } catch (error) {
      console.error('Error deleting repertoire:', error);
    }
  }

  async function resetBoard() {
    const { Chess } = await import('chess.js');
    chess = new Chess();
    fen = 'start';
    selectedSquare = null;
    fullMoveHistory = [];
    currentHistoryIndex = -1;
    currentPath = [];
    currentNode = moveTree;
    initializeBoard();
  }

  async function fetchLichessOpening() {
    try {
      // Convert 'start' to the actual starting position FEN
      const fenToSend = fen === 'start' ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' : fen;
      const response = await fetch(`https://explorer.lichess.ovh/lichess?fen=${encodeURIComponent(fenToSend)}`);
      if (response.ok) {
        openingData = await response.json();
      } else {
        console.error('Failed to fetch opening data:', response.status, response.statusText);
      }
    } catch (error) {
      console.error('Failed to fetch opening data:', error);
    }
  }

  function displayRepertoire() {
    showRepertoireModal = true;
    
    // Auto-select the current position or starting position
    if (selectedRepertoireId && moveTree) {
      const currentFen = fen === 'start' ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' : fen;
      const normalizedCurrentFen = currentFen.split(' ').slice(0, 4).join(' ');
      
      // Find the current position in the graph
      const graph = buildPositionGraph();
      const currentNode = graph.nodes.find(node => node.fen === normalizedCurrentFen);
      
      if (currentNode) {
        selectedNode = currentNode;
      } else {
        // If current position not found, select the root node
        const rootNode = graph.nodes.find(node => node.isRoot);
        if (rootNode) {
          selectedNode = rootNode;
        }
      }
      
      // Update the position board after selecting the node
      setTimeout(() => updatePositionBoard(), 100);
    }
  }

  function closeRepertoireModal() {
    showRepertoireModal = false;
  }

  function makeMove(san) {
    if (!chess) return;
    const move = chess.move(san);
    if (move) {
      fen = chess.fen();
      addMoveToTree(move.from, move.to, move.san);
      selectedSquare = null;
      legalMoves = getLegalMoves();
      updateBoard();
    }
  }

  function showMoveArrow(move) {
    hoveredMove = move;
    if (board) {
      board.setShapes([{
        orig: move.uci.slice(0, 2),
        dest: move.uci.slice(2, 4),
        brush: 'green'
      }]);
    }
  }

  function clearMoveArrow() {
    hoveredMove = null;
    if (board) {
      board.setShapes([]);
    }
  }

  function getMovePercents(move) {
    const total = move.white + move.black + move.draws;
    return {
      total,
      whitePct: total > 0 ? Math.round((move.white / total) * 100) : 0,
      blackPct: total > 0 ? Math.round((move.black / total) * 100) : 0,
      drawPct: total > 0 ? Math.round((move.draws / total) * 100) : 0
    };
  }

  function buildPositionGraph() {
    const nodes = new Map(); // fen -> node
    const edges = []; // array of edges
    
    // Helper function to normalize FEN (remove last two numbers)
    function normalizeFen(fen) {
      const parts = fen.split(' ');
      return parts.slice(0, 4).join(' '); // Remove move counter and halfmove clock
    }
    
    // Helper function to determine whose turn it is from FEN
    function getTurnFromFen(fen) {
      const parts = fen.split(' ');
      return parts[1]; // 'w' for white, 'b' for black
    }
    
    // Add root node
    const rootFen = normalizeFen(moveTree.fen);
    nodes.set(rootFen, {
      id: rootFen,
      fen: rootFen,
      fullFen: moveTree.fen,
      isRoot: true,
      isCurrent: false,
      moves: [],
      turn: getTurnFromFen(moveTree.fen)
    });
    
    // Recursive function to build graph
    function addNodeToGraph(node, parentFen = null, path = []) {
      if (!node.moves) return;
      
      node.moves.forEach((move, index) => {
        const currentPath = [...path, index];
        const moveFen = normalizeFen(move.fen);
        
        // Create or get the target node
        if (!nodes.has(moveFen)) {
          nodes.set(moveFen, {
            id: moveFen,
            fen: moveFen,
            fullFen: move.fen,
            isRoot: false,
            isCurrent: false,
            moves: [],
            turn: getTurnFromFen(move.fen)
          });
        }
        
        const targetNode = nodes.get(moveFen);
        
        // Add edge
        edges.push({
          from: parentFen || rootFen,
          to: moveFen,
          move: move,
          path: currentPath
        });
        
        // Recursively process child moves
        addNodeToGraph(move, moveFen, currentPath);
      });
    }
    
    // Build the graph starting from root
    addNodeToGraph(moveTree);
    
    // Now populate each node's moves array with moves that follow FROM that position
    const nodeArray = Array.from(nodes.values());
    nodeArray.forEach(node => {
      // Find all edges that start from this node
      const outgoingEdges = edges.filter(edge => edge.from === node.fen);
      node.moves = outgoingEdges.map(edge => ({
        ...edge.move,
        path: edge.path,
        toFen: edge.to
      }));
    });
    
    // Mark current position
    const currentFen = normalizeFen(fen);
    if (nodes.has(currentFen)) {
      nodes.get(currentFen).isCurrent = true;
    }
    
    // Mark selected node if different from current
    if (selectedNode && selectedNode.fen !== currentFen) {
      const selectedFen = normalizeFen(selectedNode.fen);
      if (nodes.has(selectedFen)) {
        nodes.get(selectedFen).isSelected = true;
      }
    }
    
    // Calculate node positions using a simple layout algorithm
    const positions = calculateNodePositions(nodeArray, edges);
    
    // Add positions to nodes
    nodeArray.forEach((node, index) => {
      node.x = positions[index].x;
      node.y = positions[index].y;
    });
    
    return {
      nodes: nodeArray,
      edges: edges
    };
  }

  function calculateNodePositions(nodes, edges) {
    const positions = [];
    const width = 800;
    const height = 500;
    const nodeRadius = 25;
    const levelHeight = 100;
    const nodeSpacing = 150;
    
    // Build adjacency list
    const adjacency = new Map();
    const children = new Map();
    
    nodes.forEach(node => {
      adjacency.set(node.fen, []);
      children.set(node.fen, []);
    });
    
    edges.forEach(edge => {
      adjacency.get(edge.from).push(edge.to);
      children.get(edge.from).push(edge.to);
    });
    
    // Find root
    const root = nodes.find(node => node.isRoot);
    if (!root) return positions;
    
    // Calculate subtree sizes and positions recursively
    const subtreeSizes = new Map();
    const nodePositions = new Map();
    
    function calculateSubtreeSize(nodeFen) {
      if (subtreeSizes.has(nodeFen)) return subtreeSizes.get(nodeFen);
      
      const childNodes = children.get(nodeFen) || [];
      if (childNodes.length === 0) {
        subtreeSizes.set(nodeFen, 1);
        return 1;
      }
      
      let totalSize = 0;
      childNodes.forEach(childFen => {
        totalSize += calculateSubtreeSize(childFen);
      });
      
      subtreeSizes.set(nodeFen, Math.max(1, totalSize));
      return subtreeSizes.get(nodeFen);
    }
    
    function positionNode(nodeFen, x, y, availableWidth) {
      const node = nodes.find(n => n.fen === nodeFen);
      if (!node) return;
      
      nodePositions.set(nodeFen, { x, y });
      
      const childNodes = children.get(nodeFen) || [];
      if (childNodes.length === 0) return;
      
      const totalChildSize = childNodes.reduce((sum, child) => sum + calculateSubtreeSize(child), 0);
      let currentX = x - (availableWidth / 2);
      
      childNodes.forEach(childFen => {
        const childSize = calculateSubtreeSize(childFen);
        const childWidth = (childSize / totalChildSize) * availableWidth;
        const childX = currentX + (childWidth / 2);
        
        positionNode(childFen, childX, y + levelHeight, childWidth);
        currentX += childWidth;
      });
    }
    
    // Calculate all subtree sizes first
    calculateSubtreeSize(root.fen);
    
    // Position the tree starting from root
    positionNode(root.fen, width / 2, 50, width - 100);
    
    // Convert to array format
    nodes.forEach(node => {
      const pos = nodePositions.get(node.fen);
      if (pos) {
        positions.push(pos);
      } else {
        // Fallback for nodes not in the tree
        positions.push({ x: 100, y: 100 });
      }
    });
    
    return positions;
  }

  function selectNode(node) {
    selectedNode = node;
    updatePositionBoard();
  }

  function updatePositionBoard() {
    if (!selectedNode) return;
    
    // Wait for the DOM to update
    setTimeout(() => {
      const boardElement = document.querySelector('.position-board');
      if (boardElement) {
        // Clear existing board
        boardElement.innerHTML = '';
        
        // Create a new chessground instance for the position
        const positionBoard = Chessground(boardElement, {
          fen: selectedNode.fullFen,
          orientation: 'white',
          movable: { free: false },
          drawable: { enabled: false },
          coordinates: true,
          viewOnly: true
        });
      }
    }, 10);
  }

  function renderMoveTree(node, depth = 0, path = []) {
    const result = [];
    if (node.moves && node.moves.length > 0) {
      node.moves.forEach((move, index) => {
        const currentPath = [...path, index];
        result.push({
          move,
          depth,
          index,
          path: currentPath,
          children: renderMoveTree(move, depth + 1, currentPath)
        });
      });
    }
    return result;
  }

  function deleteVariation(path) {
    // Navigate to the parent node
    let parent = moveTree;
    for (let i = 0; i < path.length - 1; i++) {
      parent = parent.moves[path[i]];
    }
    
    // Remove the move at the specified path
    if (parent.moves && parent.moves.length > path[path.length - 1]) {
      parent.moves.splice(path[path.length - 1], 1);
    }
  }

  async function navigateToMove(path) {
    // Navigate to the specified move in the tree
    currentPath = [...path];
    currentNode = navigateToNode(moveTree, currentPath);
    
    // Reconstruct the chess position
    const { Chess } = await import('chess.js');
    chess = new Chess();
    
    // Build the move history up to this point
    fullMoveHistory = [];
    currentHistoryIndex = -1;
    
    let current = moveTree;
    for (let i = 0; i < path.length; i++) {
      if (current.moves && current.moves[path[i]]) {
        const move = current.moves[path[i]];
        chess.move(move);
        fullMoveHistory.push({ 
          move, 
          treePath: path.slice(0, i + 1), 
          timestamp: Date.now() 
        });
        currentHistoryIndex = i;
        current = move;
      }
    }
    
    fen = chess.fen();
    selectedSquare = null;
    updateBoard();
    
    // Update the selected node in the graph to show the new position
    const currentFen = fen === 'start' ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' : fen;
    const normalizedCurrentFen = currentFen.split(' ').slice(0, 4).join(' ');
    
    const graph = buildPositionGraph();
    const newNode = graph.nodes.find(node => node.fen === normalizedCurrentFen);
    if (newNode) {
      selectedNode = newNode;
      updatePositionBoard();
    }
  }

  // Computed property for current position
  $: currentPosition = {
    moves: fullMoveHistory.slice(0, currentHistoryIndex + 1).map(h => h.move)
  };

  function isMoveInRepertoire(moveIndex) {
    // Check if the move at the given index is part of the current repertoire tree
    if (moveIndex >= fullMoveHistory.length) return false;
    
    const historyEntry = fullMoveHistory[moveIndex];
    
    // If the move has the isRepertoireMove flag, use that
    if (historyEntry.hasOwnProperty('isRepertoireMove')) {
      return historyEntry.isRepertoireMove;
    }
    
    // For moves loaded from JSON (legacy), check if they have treePath
    if (!historyEntry.treePath) return false;
    
    // Check if this path exists in the current move tree
    let current = moveTree;
    for (const index of historyEntry.treePath) {
      if (!current.moves || !current.moves[index]) {
        return false;
      }
      current = current.moves[index];
    }
    
    return true;
  }
</script>

<div class="container">
  <h1>Chess Repertoire Builder</h1>
  
  <div class="controls">
    <div class="repertoire-selector">
      <label for="repertoire-select">Select Repertoire:</label>
      <div class="repertoire-controls">
        <select 
          id="repertoire-select"
          bind:value={selectedRepertoireId} 
          on:change={onRepertoireChange}
          class="repertoire-dropdown"
        >
          {#if repertoires.length === 0}
            <option value={null}>No repertoires available</option>
          {:else}
            {#each repertoires as repertoire}
              <option value={repertoire.id}>
                {repertoire.name} ({repertoire.color})
              </option>
            {/each}
          {/if}
        </select>
        {#if repertoires.length > 0 && selectedRepertoireId}
          <button 
            on:click={() => deleteRepertoire(selectedRepertoireId)}
            class="btn btn-danger btn-small"
            title="Delete current repertoire"
          >
            ×
          </button>
        {/if}
      </div>
    </div>
    <button on:click={createNewRepertoire} class="btn btn-success">Create New Repertoire</button>
    <button on:click={saveRepertoire} class="btn btn-primary" disabled={isLoading}>
      {isLoading ? 'Saving...' : 'Save Repertoire'}
    </button>
    {#if saveStatus}
      <span class="save-status {saveStatus.includes('failed') ? 'error' : 'success'}">{saveStatus}</span>
    {/if}
    <button on:click={fetchLichessOpening} class="btn btn-info">Show Lichess Data</button>
    <button on:click={displayRepertoire} class="btn btn-secondary">Display Repertoire</button>
    <button on:click={toggleRepertoireColor} class="btn btn-repertoire">
      {repertoireColor === 'white' ? 'White' : 'Black'} Repertoire
    </button>
  </div>

  <div class="main-content-3col">
    <div class="notes-section">
      <h3>Repertoire Notes</h3>
      {#if selectedRepertoireId}
        <textarea 
          bind:value={repertoireNotes} 
          placeholder="Add general notes about this repertoire..."
          class="notes-textarea"
        ></textarea>
      {:else}
        <textarea 
          disabled
          placeholder="Create a repertoire first to add notes..."
          class="notes-textarea"
        ></textarea>
      {/if}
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
        {#each fullMoveHistory as historyEntry, i}
          {#if i % 2 === 0}
            <span class="move-number">{Math.floor(i/2) + 1}.</span>
          {/if}
          <span 
            class="move-history-item {isMoveInRepertoire(i) ? 'in-repertoire' : ''} {i === currentHistoryIndex ? 'current-move' : ''}"
            on:click={() => navigateToHistoryMove(i)}
            title="Click to go to this move"
          >
            {historyEntry.move.san}
          </span>
        {/each}
      </div>
    </div>
  </div>

  {#if showRepertoireModal}
    <div class="modal-overlay" on:click={closeRepertoireModal}>
      <div class="modal-content" on:click|stopPropagation>
        <div class="modal-header">
          <h2>Repertoire: {selectedRepertoireId ? repertoireName : 'No Repertoire Selected'}</h2>
          <button on:click={closeRepertoireModal} class="close-button">&times;</button>
        </div>
        
        <div class="modal-body">
          <div class="repertoire-tree">
            <h3>Position Graph</h3>
            {#if !selectedRepertoireId}
              <p class="empty-repertoire">No repertoire selected. Create a new repertoire to get started.</p>
            {:else if !moveTree.moves || moveTree.moves.length === 0}
              <p class="empty-repertoire">No moves in this repertoire yet.</p>
            {:else}
              {@const graph = buildPositionGraph()}
              <div class="position-graph-container">
                <svg class="graph-svg" width="100%" height="600" viewBox="0 0 800 600">
                  <!-- Edges -->
                  {#each graph.edges as edge}
                    {@const fromNode = graph.nodes.find(n => n.fen === edge.from)}
                    {@const toNode = graph.nodes.find(n => n.fen === edge.to)}
                    {#if fromNode && toNode}
                      <line 
                        x1="{fromNode.x}" y1="{fromNode.y}" 
                        x2="{toNode.x}" y2="{toNode.y}" 
                        class="graph-edge"
                        data-from="{edge.from}" 
                        data-to="{edge.to}"
                      />
                      <!-- Edge label -->
                      <text 
                        x="{(fromNode.x + toNode.x) / 2}" 
                        y="{(fromNode.y + toNode.y) / 2 - 5}" 
                        class="edge-label"
                        text-anchor="middle"
                      >
                        {edge.move.san}
                      </text>
                    {/if}
                  {/each}
                  
                  <!-- Nodes -->
                  {#each graph.nodes as node, i}
                    <g class="position-node {node.isRoot ? 'root-node' : ''} {node.isCurrent ? 'current-node' : ''}" 
                       data-fen="{node.fen}"
                       transform="translate({node.x}, {node.y})"
                       on:click={() => selectNode(node)}>
                      <circle cx="0" cy="0" r="20" class="node-circle" />
                      <text x="0" y="0" class="node-label" text-anchor="middle" dy="0.35em">
                        {node.isRoot ? 'S' : i + 1}
                      </text>
                      {#if node.isCurrent}
                        <circle cx="0" cy="0" r="25" class="current-ring" />
                      {/if}
                      {#if node.isSelected}
                        <circle cx="0" cy="0" r="30" class="selected-ring" />
                      {/if}
                    </g>
                  {/each}
                </svg>
                
                <!-- Node details panel -->
                <div class="node-details-panel">
                  <h4>Position Details</h4>
                  <div class="selected-node-info">
                    {#if selectedNode}
                      <div class="position-board-container">
                        <div class="position-board" data-fen={selectedNode.fullFen}></div>
                      </div>
                      {#if selectedNode.moves && selectedNode.moves.length > 0}
                        <div class="selected-moves">
                          <h5>Moves from this position ({selectedNode.turn === 'w' ? 'White' : 'Black'} to move):</h5>
                          {#each selectedNode.moves as moveData}
                            <div class="graph-move-item {selectedNode.turn === 'w' ? 'white-move' : 'black-move'}" on:click={() => navigateToMove(moveData.path)}>
                              <span class="move-san">{moveData.san}</span>
                              {#if moveData.notes}
                                <span class="move-notes">({moveData.notes})</span>
                              {/if}
                              <div class="move-actions">
                                <button 
                                  class="btn btn-small btn-danger" 
                                  on:click|stopPropagation={() => deleteVariation(moveData.path)}
                                  title="Delete this variation"
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          {/each}
                        </div>
                      {:else}
                        <p>No moves from this position</p>
                      {/if}
                    {:else}
                      <p class="selected-fen">Click a node to see details</p>
                    {/if}
                  </div>
                </div>
              </div>
            {/if}
          </div>
          
          <div class="repertoire-notes">
            <h3>Repertoire Notes</h3>
            {#if selectedRepertoireId}
              <textarea bind:value={repertoireNotes} class="notes-textarea" placeholder="Add notes about this repertoire..."></textarea>
            {:else}
              <textarea disabled class="notes-textarea" placeholder="Create a repertoire first to add notes..."></textarea>
            {/if}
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
    background: #FDF5E6;
    min-height: 100vh;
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

  .repertoire-controls {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .repertoire-dropdown {
    padding: 8px 12px;
    border: 1px solid #ddd;
    border-radius: 4px;
    font-size: 14px;
    background: white;
    min-width: 200px;
  }

  .save-status {
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 14px;
    font-weight: bold;
  }

  .save-status.success {
    background-color: #F5DEB3;
    color: #8B4513;
    border: 1px solid #DEB887;
  }

  .save-status.error {
    background-color: #F4A460;
    color: #8B4513;
    border: 1px solid #D2691E;
  }

  .btn {
    padding: 8px 16px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
  }

  .btn-primary { background-color: #8B4513; color: white; }
  .btn-secondary { background-color: #A0522D; color: white; }
  .btn-warning { background-color: #D2691E; color: white; }
  .btn-info { background-color: #CD853F; color: white; }
  .btn-success { background-color: #8FBC8F; color: white; }
  .btn-danger { background-color: #B8860B; color: white; }
  .btn-small { padding: 4px 8px; font-size: 12px; }
  .btn-orientation { background-color: #8FBC8F; color: white; }
  .btn-repertoire { background-color: #8B4513; color: white; }

  .main-content-3col {
    display: grid;
    grid-template-columns: 1fr 420px 1.2fr;
    gap: 30px;
    align-items: flex-start;
    margin-top: 30px;
  }
  .notes-section {
    background: #FAEBD7;
    padding: 20px;
    border-radius: 8px;
    min-width: 220px;
    max-width: 320px;
    height: fit-content;
    border: 1px solid #DEB887;
  }
  .explorer-section {
    background: #FAEBD7;
    padding: 20px;
    border-radius: 8px;
    min-width: 260px;
    max-width: 400px;
    height: fit-content;
    border: 1px solid #DEB887;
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
    background: #FAEBD7;
    padding: 10px;
    border-radius: 4px;
    border: 1px solid #DEB887;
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
    background: #FAEBD7;
    border: 1px solid #DEB887;
    border-radius: 4px;
    padding: 8px;
    margin-bottom: 10px;
  }

  .opening-stats-compact {
    display: flex;
    justify-content: space-between;
    margin-bottom: 8px;
    padding: 4px;
    background: #DEB887;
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
    color: #8B4513;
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
    color: #8B4513;
    background: #FAEBD7;
    border-radius: 4px;
    border: 1px solid #DEB887;
  }

  .move-history {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px;
    background: #FAEBD7;
    border-radius: 4px;
    font-family: monospace;
    align-items: center;
    border: 1px solid #DEB887;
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
    color: #8B4513;
    font-style: italic;
    text-align: center;
    padding: 20px;
  }

  .position-graph-container {
    display: flex;
    gap: 20px;
    height: 600px;
  }

  .graph-svg {
    flex: 1;
    border: 1px solid #DEB887;
    border-radius: 8px;
    background: #FAEBD7;
  }

  .graph-edge {
    stroke: #6c757d;
    stroke-width: 2;
    fill: none;
  }

  .edge-label {
    font-size: 12px;
    font-weight: bold;
    fill: #495057;
    pointer-events: none;
  }

  .position-node {
    cursor: pointer;
  }

  .node-circle {
    fill: #e9ecef;
    stroke: #6c757d;
    stroke-width: 2;
  }

  .position-node.root-node .node-circle {
    fill: #d4edda;
    stroke: #28a745;
  }

  .position-node.current-node .node-circle {
    fill: #e3f2fd;
    stroke: #007bff;
  }

  .position-node.selected-node .node-circle {
    fill: #FFE4B5;
    stroke: #D2691E;
  }

  .current-ring {
    fill: none;
    stroke: #007bff;
    stroke-width: 3;
    stroke-dasharray: 5,5;
  }

  .selected-ring {
    fill: none;
    stroke: #D2691E;
    stroke-width: 3;
    stroke-dasharray: 3,3;
  }

  .node-label {
    font-size: 14px;
    font-weight: bold;
    fill: #495057;
    pointer-events: none;
  }

  .position-node.root-node .node-label {
    fill: #155724;
  }

  .position-node.current-node .node-label {
    fill: #007bff;
  }

  .node-details-panel {
    width: 300px;
    background: #FAEBD7;
    border: 1px solid #DEB887;
    border-radius: 8px;
    padding: 15px;
    overflow-y: auto;
  }

  .node-details-panel h4 {
    margin: 0 0 15px 0;
    color: #333;
  }

  .position-board-container {
    margin-bottom: 15px;
    display: flex;
    justify-content: center;
  }

  .position-board {
    width: 200px;
    height: 200px;
    border: 2px solid #8B4513;
    border-radius: 4px;
  }

  .selected-moves h5 {
    margin: 0 0 10px 0;
    color: #495057;
  }

  .graph-move-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    background: #FAEBD7;
    border: 1px solid #DEB887;
    border-radius: 4px;
    cursor: pointer;
    transition: background-color 0.2s;
    margin-bottom: 6px;
  }

  .graph-move-item:hover {
    background: #DEB887;
  }

  .graph-move-item .move-san {
    font-family: monospace;
    font-size: 14px;
    font-weight: bold;
    color: #333;
  }

  .graph-move-item .move-notes {
    font-size: 12px;
    color: #666;
    font-style: italic;
  }

  .graph-move-item.white-move {
    border-left: 4px solid #FAEBD7;
    background: #FAEBD7;
  }

  .graph-move-item.black-move {
    border-left: 4px solid #8B4513;
    background: #DEB887;
  }

  .graph-move-item.white-move .move-san {
    color: #333;
  }

  .graph-move-item.black-move .move-san {
    color: #222;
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

  .move-item.selected {
    border-color: #007bff;
    background: #e3f2fd;
    box-shadow: 0 0 0 2px rgba(0, 123, 255, 0.25);
  }

  .move-item.selected.variation {
    background: #e3f2fd;
    border-color: #007bff;
  }

  .move-history-item {
    background: #DEB887;
    border: 1px solid #8B4513;
    border-radius: 3px;
    padding: 2px 6px;
    color: #8B4513;
    cursor: pointer;
    transition: background-color 0.2s, transform 0.1s;
    display: inline-block;
  }

  .move-history-item:hover {
    background: #D2691E;
    color: white;
    transform: scale(1.05);
  }

  .move-number {
    font-weight: bold;
    color: #495057;
    cursor: default;
    display: inline-block;
  }

  .move-history-item.in-repertoire {
    background: #8FBC8F;
    border: 1px solid #556B2F;
    color: #2F4F2F;
  }

  .move-history-item.current-move {
    background: #8B4513;
    border: 1px solid #654321;
    color: white;
    font-weight: bold;
  }

  .move-history-item.in-repertoire.current-move {
    background: #556B2F;
    border: 1px solid #2F4F2F;
    color: white;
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
