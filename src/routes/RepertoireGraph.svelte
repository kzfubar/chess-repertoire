<script>
  import { onMount } from 'svelte';
  import { Chessground } from 'chessground';
  import 'chessground/assets/chessground.base.css';
  import 'chessground/assets/chessground.brown.css';
  import { createEventDispatcher } from 'svelte';

  export let moveTree = { fen: 'start', moves: [] };
  export let currentFen = 'start';
  export let repertoireName = '';
  export let repertoireNotes = '';
  export let selectedRepertoireId = null;
  export let onSaveRepertoire = () => {};
  export let onClose = () => {};

  let selectedNode = null;
  let positionBoard = null;
  let svgElement = null;
  let isDragging = false;
  let lastMousePos = { x: 0, y: 0 };
  let transform = { x: 0, y: 0, scale: 1 };
  let viewBox = { x: 0, y: 0, width: 800, height: 600 };

  const dispatch = createEventDispatcher();

  onMount(() => {
    // Auto-select the current position or starting position
    if (selectedRepertoireId && moveTree) {
      const normalizedCurrentFen = currentFen === 'start' 
        ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
        : currentFen;
      const normalizedFen = normalizedCurrentFen.split(' ').slice(0, 4).join(' ');
      
      // Find the current position in the graph
      const graph = buildPositionGraph();
      const currentNode = graph.nodes.find(node => node.fen === normalizedFen);
      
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

    // Add global mouse event listeners for dragging
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('mouseleave', handleMouseUp);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('mouseleave', handleMouseUp);
    };
  });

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
    const normalizedCurrentFen = normalizeFen(currentFen);
    if (nodes.has(normalizedCurrentFen)) {
      nodes.get(normalizedCurrentFen).isCurrent = true;
    }
    
    // Mark selected node if different from current
    if (selectedNode && selectedNode.fen !== normalizedCurrentFen) {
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
    const height = 600;
    const nodeRadius = 25;
    const rowHeight = 80;
    const nodeSpacing = 120;
    
    // Build adjacency list and track levels
    const adjacency = new Map();
    const children = new Map();
    const nodeLevels = new Map(); // fen -> level (0 = root, 1 = first move, etc.)
    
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
    
    // Calculate levels for each node using BFS
    const queue = [{ fen: root.fen, level: 0 }];
    const visited = new Set();
    
    while (queue.length > 0) {
      const { fen, level } = queue.shift();
      if (visited.has(fen)) continue;
      
      visited.add(fen);
      nodeLevels.set(fen, level);
      
      const childNodes = children.get(fen) || [];
      childNodes.forEach(childFen => {
        if (!visited.has(childFen)) {
          queue.push({ fen: childFen, level: level + 1 });
        }
      });
    }
    
    // Group nodes by level
    const nodesByLevel = new Map();
    nodes.forEach(node => {
      const level = nodeLevels.get(node.fen) || 0;
      if (!nodesByLevel.has(level)) {
        nodesByLevel.set(level, []);
      }
      nodesByLevel.get(level).push(node);
    });
    
    // Calculate positions for each level
    const maxLevel = Math.max(...nodesByLevel.keys());
    
    nodesByLevel.forEach((levelNodes, level) => {
      const y = (level * rowHeight) + (rowHeight / 2); // Start at 0, center in row
      const totalWidth = (levelNodes.length - 1) * nodeSpacing;
      const startX = (width - totalWidth) / 2;
      
      levelNodes.forEach((node, index) => {
        const x = startX + (index * nodeSpacing);
        positions.push({ x, y });
      });
    });
    
    // Map positions back to nodes in the correct order
    const finalPositions = [];
    nodes.forEach(node => {
      const level = nodeLevels.get(node.fen) || 0;
      const levelNodes = nodesByLevel.get(level) || [];
      const nodeIndex = levelNodes.findIndex(n => n.fen === node.fen);
      
      if (nodeIndex !== -1) {
        const y = (level * rowHeight) + (rowHeight / 2); // Start at 0, center in row
        const totalWidth = (levelNodes.length - 1) * nodeSpacing;
        const startX = (width - totalWidth) / 2;
        const x = startX + (nodeIndex * nodeSpacing);
        finalPositions.push({ x, y });
      } else {
        // Fallback for nodes not in the tree
        finalPositions.push({ x: 100, y: 100 });
      }
    });
    
    return finalPositions;
  }

  function getNodeLevel(node, edges) {
    if (node.isRoot) return 0;
    
    // Find the edge that leads to this node
    const incomingEdge = edges.find(edge => edge.to === node.fen);
    if (incomingEdge) {
      return incomingEdge.path.length;
    }
    
    return 0;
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
        positionBoard = Chessground(boardElement, {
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

  function deleteVariation(path) {
    // Navigate to the parent node
    let parent = moveTree;
    for (let i = 0; i < path.length - 1; i++) {
      parent = parent.moves[path[i]];
    }
    // Remove the move at the specified path
    if (parent.moves && parent.moves.length > path[path.length - 1]) {
      parent.moves.splice(path[path.length - 1], 1);
      // Save the updated repertoire
      onSaveRepertoire();
      // Force Svelte to re-render the graph
      moveTree = { ...moveTree };
    }
  }

  function navigateToMove(path) {
    // Dispatch an event to the parent component
    const event = new CustomEvent('navigateToMove', {
      detail: { path }
    });
    dispatchEvent(event);
  }

  function navigateToFen(fen) {
    dispatch('navigateToFen', { fen });
  }

  function handleMouseDown(event) {
    if (event.button === 0) { // Left mouse button only
      isDragging = true;
      lastMousePos = { x: event.clientX, y: event.clientY };
      event.preventDefault();
    }
  }

  function handleMouseMove(event) {
    if (isDragging) {
      const deltaX = event.clientX - lastMousePos.x;
      const deltaY = event.clientY - lastMousePos.y;
      
      transform.x += deltaX / transform.scale;
      transform.y += deltaY / transform.scale;
      
      lastMousePos = { x: event.clientX, y: event.clientY };
      updateViewBox();
      event.preventDefault();
    }
  }

  function handleMouseUp() {
    isDragging = false;
  }

  function handleWheel(event) {
    event.preventDefault();
    
    const rect = svgElement.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;
    
    // Convert mouse position to SVG coordinates
    const svgX = (mouseX - transform.x) / transform.scale;
    const svgY = (mouseY - transform.y) / transform.scale;
    
    // Calculate zoom factor (reduced to 20% of original speed)
    const zoomFactor = event.deltaY > 0 ? 0.98 : 1.02;
    const newScale = Math.max(0.1, Math.min(5, transform.scale * zoomFactor));
    
    // Adjust transform to zoom towards mouse position
    transform.x = mouseX - svgX * newScale;
    transform.y = mouseY - svgY * newScale;
    transform.scale = newScale;
    
    updateViewBox();
  }

  function updateViewBox() {
    if (svgElement) {
      const rect = svgElement.getBoundingClientRect();
      viewBox.x = -transform.x / transform.scale;
      viewBox.y = -transform.y / transform.scale;
      viewBox.width = rect.width / transform.scale;
      viewBox.height = rect.height / transform.scale;
      
      svgElement.setAttribute('viewBox', `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`);
    }
  }

  function resetZoom() {
    transform = { x: 0, y: 0, scale: 1 };
    viewBox = { x: 0, y: 0, width: 800, height: 600 };
    updateViewBox();
  }

  // Touch events for mobile
  let touchStart = null;
  let initialTransform = null;

  function handleTouchStart(event) {
    if (event.touches.length === 1) {
      touchStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY
      };
      initialTransform = { ...transform };
    }
  }

  function handleTouchMove(event) {
    if (event.touches.length === 1 && touchStart && initialTransform) {
      const deltaX = event.touches[0].clientX - touchStart.x;
      const deltaY = event.touches[0].clientY - touchStart.y;
      
      transform.x = initialTransform.x + deltaX;
      transform.y = initialTransform.y + deltaY;
      
      updateViewBox();
      event.preventDefault();
    }
  }

  function handleTouchEnd() {
    touchStart = null;
    initialTransform = null;
  }

  // Clean up chessground instance on component destroy
  import { onDestroy } from 'svelte';
  onDestroy(() => {
    if (positionBoard) {
      positionBoard.destroy();
    }
    // Clean up global event listeners
    document.removeEventListener('mouseup', handleMouseUp);
    document.removeEventListener('mouseleave', handleMouseUp);
  });
</script>

<div class="modal-overlay" on:click={onClose}>
  <div class="modal-content" on:click|stopPropagation>
    <div class="modal-header">
      <h2>Repertoire: {selectedRepertoireId ? repertoireName : 'No Repertoire Selected'}</h2>
      <button on:click={onClose} class="close-button">&times;</button>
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
            <div class="graph-controls">
              <button class="btn btn-small btn-secondary" on:click={resetZoom} title="Reset zoom and pan">
                Reset View
              </button>
            </div>
            <svg 
              bind:this={svgElement}
              class="graph-svg" 
              width="100%" 
              height="600" 
              viewBox="0 0 800 600" 
              on:mousedown={handleMouseDown} 
              on:mousemove={handleMouseMove} 
              on:mouseup={handleMouseUp} 
              on:wheel={handleWheel} 
              on:touchstart={handleTouchStart} 
              on:touchmove={handleTouchMove} 
              on:touchend={handleTouchEnd}
            >
              <!-- Background rows for turns -->
              {#if graph.nodes.length > 0}
                {@const maxLevel = Math.max(...graph.nodes.map(n => getNodeLevel(n, graph.edges)))}
                {#each Array.from({length: maxLevel + 1}, (_, i) => i) as level}
                  {@const isWhiteTurn = level % 2 === 0}
                  <rect 
                    x="0" 
                    y="{level * 80}"
                    width="800" 
                    height="80" 
                    class="turn-row {isWhiteTurn ? 'white-turn' : 'black-turn'}"
                    opacity="0.1"
                  />
                  <text 
                    x="10" 
                    y="{40 + level * 80}"
                    class="turn-label {isWhiteTurn ? 'white-turn-text' : 'black-turn-text'}"
                    font-size="14"
                    font-weight="bold"
                  >
                    {isWhiteTurn ? 'White to move' : 'Black to move'}
                  </text>
                {/each}
              {/if}
              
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
                   on:click={(e) => {
                     if (!isDragging) {
                       selectNode(node);
                     }
                   }}>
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
                    <div class="position-board" data-fen={selectedNode.fullFen} on:click={() => navigateToFen(selectedNode.fullFen)} style="cursor:pointer;"></div>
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
      <button on:click={onSaveRepertoire} class="btn btn-primary">Save Repertoire</button>
      <button on:click={onClose} class="btn btn-secondary">Close</button>
    </div>
  </div>
</div>

<style>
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
    width: 95%;
    max-width: 1400px;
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
    position: relative;
  }

  .graph-controls {
    position: absolute;
    top: 10px;
    left: 10px;
    z-index: 10;
  }

  .graph-svg {
    flex: 1;
    border: 1px solid #DEB887;
    border-radius: 8px;
    background: #FAEBD7;
    cursor: grab;
    user-select: none;
    -webkit-user-select: none;
    -moz-user-select: none;
    -ms-user-select: none;
  }

  .graph-svg:active {
    cursor: grabbing;
  }

  .turn-row {
    fill: #DEB887;
  }

  .turn-row.white-turn {
    fill: #F5F5DC;
  }

  .turn-row.black-turn {
    fill: #DEB887;
  }

  .turn-label {
    fill: #8B4513;
  }

  .turn-label.white-turn-text {
    fill: #2F4F2F;
  }

  .turn-label.black-turn-text {
    fill: #8B4513;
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

  .btn {
    padding: 8px 16px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
  }

  .btn-primary { background-color: #8B4513; color: white; }
  .btn-secondary { background-color: #A0522D; color: white; }
  .btn-danger { background-color: #B8860B; color: white; }
  .btn-small { padding: 4px 8px; font-size: 12px; }

  .move-actions {
    margin-left: auto;
    display: flex;
    gap: 4px;
  }

  .graph-move-item .btn-danger {
    padding: 2px 6px;
    font-size: 10px;
    border-radius: 3px;
    min-width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .graph-move-item .btn-danger:hover {
    background-color: #c82333;
  }

  .repertoire-notes h3 {
    margin-top: 0;
    margin-bottom: 10px;
    color: #333;
  }

  .notes-textarea {
    width: 100%;
    height: 100px;
    padding: 10px;
    border: 1px solid #ddd;
    border-radius: 4px;
    resize: vertical;
  }

  .modal-footer {
    padding: 20px;
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    border-top: 1px solid #eee;
  }

  @media (max-width: 768px) {
    .modal-content {
      width: 90%;
      padding: 15px;
    }
  }
</style> 